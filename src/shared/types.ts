export interface PlatformLink {
  label: string;
  url: string;
}

export interface Show {
  title: string;
  original: string;
  cover: string;
  links?: PlatformLink[];
  latest?: number;
}

export interface ScheduleEntry {
  id: string;
  episodeId?: number;
  episode?: number;
  title?: string;
  time?: string;
  dateSource: 'episode' | 'weekly';
}

export interface ScheduleSnapshot {
  generatedAt: string;
  first: string;
  last: string;
  shows: Record<string, Show>;
  days: Record<string, ScheduleEntry[]>;
  unavailable?: number;
}

export interface TrackRecord {
  title: string;
  original: string;
  cover: string;
  tracked: boolean;
  platforms: PlatformLink[];
  watched: number;
  links: Record<string, string>;
}

export type RecordsMap = Record<string, TrackRecord>;

export type ShowInfo = Show | TrackRecord;

export interface ProgressReadResponse {
  revision: number;
  records: RecordsMap;
}

export interface ProgressWriteRequest {
  revision: number;
  records: RecordsMap;
}

export interface ProgressWriteResponse {
  revision: number;
}
