export { ClipManager } from "./clip-manager";

export {
  getAutoEditService,
  type AutoEditOptions,
  type AutoEditResult,
  type CutMode,
} from "./auto-edit-service";

export {
  NestedSequenceEngine,
  getNestedSequenceEngine,
  type CompoundClip,
  type CompoundClipInstance,
} from "./nested-sequence-engine";

export { calculateProjectDuration } from "./project-duration";

export {
  getTimelineItems,
  getTrackItems,
  resolveTimelineItem,
  getMediaItemCapabilities,
  getCompoundClipId,
  createTimelineClipCapabilityResolver,
  getProjectClipCapabilities,
  getVisibleTrackRenderOrder,
  trackHasVisualItems,
  trackHasAudioItems,
  withUniversalTracksCapability,
  type TimelineItemKind,
  type ResolvedTimelineItem,
} from "./timeline-items";

export { resolveTimelinePlacement, createTimelinePlacementPlanner, type TimelinePlacementPlanner } from "./timeline-placement";

export {
  MAIN_SEQUENCE_ID,
  activateSequence,
  closeSequenceTab,
  countSequenceInstances,
  createSequence,
  createSequenceFromMedia,
  cycleMessage,
  deleteSequence,
  descendantSequenceIds,
  duplicateSequence,
  ensureSequences,
  getSequence,
  insertSequenceAsNest,
  insertScene,
  fillClipsWithScenes,
  editSceneOfClip,
  dropUnusedScenes,
  sceneOfClip,
  SCENE_LENGTH,
  isNestClip,
  listSequences,
  moveSequencesToBin,
  nestClips,
  unnestClip,
  openClipAsLayers,
  nestedSequenceIds,
  projectForSequence,
  renameSequence,
  reorderOpenSequences,
  sequenceContentDuration,
  sequenceForNestClip,
  setSequenceRange,
  syncActiveSequence,
  withNestProjection,
  wouldCreateSequenceCycle,
  type NewSequenceOptions,
  type SequenceEditResult,
  makeSubsequence,
} from "./sequences";
export {
  DEFAULT_ASSEMBLY_OPTIONS,
  orderAssemblyMedia,
  planAutomateToSequence,
  type AssemblyMethod,
  type AssemblyOptions,
  type AssemblyOrder,
  type AssemblyResult,
} from "./assembly";
export * from "./hyper-auto-edit";
