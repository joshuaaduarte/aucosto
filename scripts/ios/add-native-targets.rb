# Adds the iPhone app's native pieces to ios/App/App.xcodeproj (idempotent):
#   - ios/App/Shared/*.swift          -> App + AucostoWidgets (+ some into AucostoShare)
#   - ios/App/App/Native/*.swift      -> App
#   - AucostoWidgets target           (widgets, Live Activity, Control Center)
#   - AucostoShare target             (Share sheet)
#   - App deployment target -> iOS 17 (Live Activity buttons, interactive widgets)
# Run from the repo root:  ruby scripts/ios/add-native-targets.rb
# Needs the xcodeproj gem (gem install xcodeproj). See docs/ios-app.md.

require "xcodeproj"

PROJECT = "ios/App/App.xcodeproj"
project = Xcodeproj::Project.open(PROJECT)
app = project.targets.find { |t| t.name == "App" } or abort("App target missing")
DEPLOYMENT = "17.0"

def group_for(project, path, name = nil)
  existing = project.main_group.children.find { |c| c.respond_to?(:path) && c.path == path }
  existing || project.main_group.new_group(name || path, path)
end

def add_sources(target, group, files)
  files.each do |file|
    basename = File.basename(file)
    ref = group.files.find { |f| f.path == basename } || group.new_reference(basename)
    unless target.source_build_phase.files_references.include?(ref)
      target.source_build_phase.add_file_reference(ref)
    end
  end
end

def add_resource_ref(group, path)
  group.files.find { |f| f.path == path } || group.new_reference(path)
end

# App target: deployment target + Native/ sources.
app.build_configurations.each do |config|
  config.build_settings["IPHONEOS_DEPLOYMENT_TARGET"] = DEPLOYMENT
end
project.build_configurations.each do |config|
  config.build_settings["IPHONEOS_DEPLOYMENT_TARGET"] = DEPLOYMENT
end

app_group = project.main_group.children.find { |c| c.respond_to?(:path) && c.path == "App" }
native_group = app_group.children.find { |c| c.respond_to?(:path) && c.path == "Native" } || app_group.new_group("Native", "Native")
add_sources(app, native_group, Dir.glob("ios/App/App/Native/*.swift").sort)

shared_group = group_for(project, "Shared")
shared_files = Dir.glob("ios/App/Shared/*.swift").sort
add_sources(app, shared_group, shared_files)

def ensure_extension(project, app, name, bundle_suffix, extra_settings)
  target = project.targets.find { |t| t.name == name }
  unless target
    target = project.new_target(:app_extension, name, :ios, DEPLOYMENT, nil, :swift)
    app.add_dependency(target)
    embed = app.copy_files_build_phases.find { |p| p.name == "Embed Foundation Extensions" } ||
            app.new_copy_files_build_phase("Embed Foundation Extensions")
    embed.symbol_dst_subfolder_spec = :plug_ins
    build_file = embed.add_file_reference(target.product_reference, true)
    build_file.settings = { "ATTRIBUTES" => ["RemoveHeadersOnCopy"] }
  end
  target.build_configurations.each do |config|
    s = config.build_settings
    s["PRODUCT_BUNDLE_IDENTIFIER"] = "com.aucosto.app.#{bundle_suffix}"
    s["PRODUCT_NAME"] = "$(TARGET_NAME)"
    s["INFOPLIST_FILE"] = "#{name}/Info.plist"
    s["CODE_SIGN_ENTITLEMENTS"] = "#{name}/#{name}.entitlements"
    s["CODE_SIGN_STYLE"] = "Automatic"
    s["IPHONEOS_DEPLOYMENT_TARGET"] = DEPLOYMENT
    s["SWIFT_VERSION"] = "5.0"
    s["TARGETED_DEVICE_FAMILY"] = "1"
    s["SKIP_INSTALL"] = "YES"
    s["GENERATE_INFOPLIST_FILE"] = "NO"
    s["MARKETING_VERSION"] = "1.0"
    s["CURRENT_PROJECT_VERSION"] = "1"
    s["LD_RUNPATH_SEARCH_PATHS"] = ["$(inherited)", "@executable_path/Frameworks", "@executable_path/../../Frameworks"]
    s["APPLICATION_EXTENSION_API_ONLY"] = "YES"
    extra_settings.each { |k, v| s[k] = v }
  end
  target
end

widgets = ensure_extension(project, app, "AucostoWidgets", "widgets", {
  "SWIFT_ACTIVE_COMPILATION_CONDITIONS" => "$(inherited) WIDGET_EXTENSION",
  "ASSETCATALOG_COMPILER_WIDGET_BACKGROUND_COLOR_NAME" => "",
})
widgets_group = group_for(project, "AucostoWidgets")
add_sources(widgets, widgets_group, Dir.glob("ios/App/AucostoWidgets/*.swift").sort)
add_sources(widgets, shared_group, shared_files)
add_resource_ref(widgets_group, "Info.plist")
add_resource_ref(widgets_group, "AucostoWidgets.entitlements")

share = ensure_extension(project, app, "AucostoShare", "share", {
  "SWIFT_ACTIVE_COMPILATION_CONDITIONS" => "$(inherited) WIDGET_EXTENSION SHARE_EXTENSION",
})
share_group = group_for(project, "AucostoShare")
add_sources(share, share_group, Dir.glob("ios/App/AucostoShare/*.swift").sort)
add_sources(share, shared_group, %w[DeviceStore.swift TodayModels.swift AucostoAPI.swift].map { |f| "ios/App/Shared/#{f}" })
add_resource_ref(share_group, "Info.plist")
add_resource_ref(share_group, "AucostoShare.entitlements")

project.save
puts "Updated #{PROJECT}: targets #{project.targets.map(&:name).join(', ')}"
