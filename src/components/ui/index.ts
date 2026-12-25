// Shared presentational components for tool pages. Import from "@/components/ui".
// SegmentedButtons (client) is exported here too; importing the barrel from a
// server component is fine — the client boundary is in segmented-client.tsx.

export { PageHeader, type PageHeaderProps } from "./page-header";
export { SectionLabel, sectionLabelClass, sectionLabelStyle, type SectionLabelProps } from "./section-label";
export { Card, type CardProps } from "./card";
export { StatTile, StatGrid, type StatTileProps, type StatGridProps } from "./stat-tile";
export * from "./stat-tile-styles";
export { Segmented, type SegmentedProps } from "./segmented";
export { SegmentedButtons, type SegmentedButtonsProps } from "./segmented-client";
export * from "./segmented-styles";
export { AddButton, addButtonClass, type AddButtonProps } from "./add-button";
export { FoldChevron } from "./fold-chevron";
export { EmptyState, type EmptyStateProps } from "./empty-state";
export { ProjectChip, projectHref, type ProjectChipProps } from "./project-chip";
export {
  PersonAvatar,
  PersonChip,
  personAvatarStyle,
  personHref,
  type PersonAvatarProps,
  type PersonChipProps,
} from "./person";
export {
  TaskCheck,
  TaskRow,
  TaskMeta,
  DueChip,
  dueChipLabel,
  type TaskCheckProps,
  type TaskRowProps,
  type DueChipProps,
} from "./task";
export { Quote, type QuoteProps } from "./quote";
