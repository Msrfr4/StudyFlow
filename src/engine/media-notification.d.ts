export declare const MEDIA_NOTIFICATION_ACTIONS: string[];

export interface MediaNotificationPayload {
  state: "playing" | "paused";
  kind: "music" | "soundscape";
  title: string;
  body: string;
  subtitle: string;
  actions: string[];
}

export interface MediaNotificationSnapshot {
  active?: boolean;
  kind?: string;
  playing?: boolean;
  title?: string;
  subtitle?: string;
  queueLength?: number;
}

export declare function buildMediaNotificationPayload(
  snapshot?: MediaNotificationSnapshot,
): MediaNotificationPayload | null;

export declare function decideMediaNotificationAction(
  action: string,
  snapshot?: { active?: boolean },
): "toggle" | "stop" | "next" | "prev" | null;
export declare function ambienceSectionOrder(trackCount?: number): ("music" | "soundscapes")[];
