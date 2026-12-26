# StudyFlow service plugin: snapshots/actions are (de)serialized by
# Jackson reflection, keep their members.
-keep class com.studyflow.service.FocusSnapshot { *; }
-keep class com.studyflow.service.MediaSnapshot { *; }
-keep class com.studyflow.service.ServiceAction { *; }
-keep class com.studyflow.service.SyncFocusArgs { *; }
-keep class com.studyflow.service.SyncMediaArgs { *; }
-keep class com.studyflow.service.AcknowledgeArgs { *; }
