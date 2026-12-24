/** DTO Redmine REST API (лише поля, які використовуємо). */

export interface IdName {
  id: number;
  name: string;
}

export interface RedmineUser {
  id: number;
  login: string;
  firstname: string;
  lastname: string;
  mail?: string;
}

export interface CurrentUserResponse {
  user: RedmineUser;
}

export interface TimeEntry {
  id: number;
  project: IdName;
  issue?: { id: number };
  user: IdName;
  activity: IdName;
  hours: number;
  comments: string;
  /** YYYY-MM-DD */
  spent_on: string;
  created_on: string;
  updated_on: string;
}

export interface TimeEntriesResponse {
  time_entries: TimeEntry[];
  total_count: number;
  offset: number;
  limit: number;
}

export interface TimeEntryCreate {
  issue_id?: number;
  project_id?: number;
  spent_on: string;
  hours: number;
  activity_id?: number;
  comments: string;
}

/** Тіло PUT /time_entries/:id.json — лише змінені поля */
export type TimeEntryUpdate = Partial<Pick<TimeEntryCreate, 'spent_on' | 'hours' | 'activity_id' | 'comments'>>;

export interface TimeEntryCreateResponse {
  time_entry: TimeEntry;
}

export interface CustomFieldValue {
  id: number;
  name: string;
  /** Для multiple-полів — масив */
  value?: string | string[] | null;
  multiple?: boolean;
}

export interface Issue {
  id: number;
  project: IdName;
  tracker: IdName;
  status: IdName;
  subject: string;
  updated_on: string;
  fixed_version?: IdName;
  assigned_to?: IdName;
  priority?: IdName;
  done_ratio?: number;
  custom_fields?: CustomFieldValue[];
  /** Лише з include=allowed_statuses (Redmine 5+): куди воркфлоу дозволяє мені перевести задачу */
  allowed_statuses?: IssueStatus[];
  /** Батьківська задача (Redmine віддає лише номер) */
  parent?: { id: number };
  author?: IdName;
  created_on?: string;
  /** Лише з include=journals, від старих до нових */
  journals?: Journal[];
  /** Лише з include=relations */
  relations?: IssueRelation[];
}

/** Запис історії задачі: коментар і/або зміни полів. */
export interface Journal {
  id: number;
  user: IdName;
  notes?: string | null;
  created_on: string;
  details: { property: string; name: string; old_value?: string | null; new_value?: string | null }[];
}

/** Зв'язок між задачами: читається «issue_id — relation_type — issue_to_id». */
export interface IssueRelation {
  id: number;
  issue_id: number;
  issue_to_id: number;
  relation_type: string;
}

/** Тіло PUT /issues/:id.json */
export interface IssueUpdate {
  status_id?: number;
  assigned_to_id?: number | '';
  done_ratio?: number;
  fixed_version_id?: number | '';
  priority_id?: number;
  notes?: string;
  custom_fields?: { id: number; value: string | string[] }[];
}

export interface IssueStatus {
  id: number;
  name: string;
  is_closed?: boolean;
}

export interface IssueStatusesResponse {
  issue_statuses: IssueStatus[];
}

export interface PrioritiesResponse {
  issue_priorities: IdName[];
}

export interface Membership {
  id: number;
  user?: IdName;
  group?: IdName;
}

export interface MembershipsResponse {
  memberships: Membership[];
  total_count: number;
  offset: number;
  limit: number;
}

export interface IssuesResponse {
  issues: Issue[];
  total_count: number;
  offset: number;
  limit: number;
}

export interface IssueResponse {
  issue: Issue;
}

export interface ProjectResponse {
  project: IdName & { issue_custom_fields?: IdName[] };
}

export interface Activity {
  id: number;
  name: string;
  is_default?: boolean;
  active?: boolean;
}

export interface ActivitiesResponse {
  time_entry_activities: Activity[];
}

export interface Tracker {
  id: number;
  name: string;
}

export interface TrackersResponse {
  trackers: Tracker[];
}

export interface RedmineVersion {
  id: number;
  name: string;
  status: string;
  due_date?: string | null;
  project: IdName;
}

export interface VersionsResponse {
  versions: RedmineVersion[];
  total_count?: number;
}

export interface RedmineErrorsResponse {
  errors: string[];
}
