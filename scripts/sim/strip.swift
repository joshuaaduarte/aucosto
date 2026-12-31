// swift strip.swift in.mov out.png start step count cols [x y w h]   (crop in fractions of the screen)
// A film strip from a simulator recording. With out.gif it writes a moving picture instead.
import AVFoundation
import ImageIO
import UniformTypeIdentifiers

let a = CommandLine.arguments
let n = a.dropFirst(3).compactMap(Double.init)
let asset = AVURLAsset(url: URL(fileURLWithPath: a[1]))
let gen = AVAssetImageGenerator(asset: asset)
gen.requestedTimeToleranceBefore = .zero
gen.requestedTimeToleranceAfter = .zero
let (start, step, count, cols) = (n[0], n[1], Int(n[2]), Int(n[3]))
let crop = n.count >= 8 ? CGRect(x: n[4], y: n[5], width: n[6], height: n[7]) : CGRect(x: 0, y: 0, width: 1, height: 1)
var frames: [CGImage] = []
for i in 0..<count {
  let t = CMTime(seconds: start + step * Double(i), preferredTimescale: 600)
  guard let (img, _) = try? await gen.image(at: t) else { continue }
  let r = CGRect(x: crop.minX * Double(img.width), y: crop.minY * Double(img.height), width: crop.width * Double(img.width), height: crop.height * Double(img.height))
  if let c = img.cropping(to: r) { frames.append(c) }
}
guard let first = frames.first else { fatalError("no frames") }
let gif = a[2].hasSuffix(".gif")
let W = gif ? 420 : 360, H = W * first.height / first.width
func canvas(_ w: Int, _ h: Int) -> CGContext {
  CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
}
let out = URL(fileURLWithPath: a[2]) as CFURL
if gif {
  let d = CGImageDestinationCreateWithURL(out, UTType.gif.identifier as CFString, frames.count, nil)!
  CGImageDestinationSetProperties(d, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]] as CFDictionary)
  for f in frames {
    let c = canvas(W, H); c.interpolationQuality = .high
    c.draw(f, in: CGRect(x: 0, y: 0, width: W, height: H))
    CGImageDestinationAddImage(d, c.makeImage()!, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: step]] as CFDictionary)
  }
  CGImageDestinationFinalize(d)
} else {
  let rows = (frames.count + cols - 1) / cols
  let c = canvas(W * cols, H * rows); c.interpolationQuality = .high
  for (i, f) in frames.enumerated() { c.draw(f, in: CGRect(x: (i % cols) * W, y: (rows - 1 - i / cols) * H, width: W, height: H)) }
  let d = CGImageDestinationCreateWithURL(out, UTType.png.identifier as CFString, 1, nil)!
  CGImageDestinationAddImage(d, c.makeImage()!, nil)
  CGImageDestinationFinalize(d)
}
print("\(frames.count) frames, video \(try await asset.load(.duration).seconds)s")
