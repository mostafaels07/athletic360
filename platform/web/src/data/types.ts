// Domain types. They mirror the data model in "Athlete360 User Journeys" (page 14)
// so the back end (go 2) can use the same names table for table.

export type ID = string;
export type ISODate = string; // YYYY-MM-DD or full ISO timestamp, stored in UTC

export type WorkspaceKind =
  | 'personal'        // an account's own space (athlete or guardian)
  | 'lab'             // Athlete 360° testing staff
  | 'coach'           // independent coach
  | 'club'
  | 'academy'
  | 'school'
  | 'group'           // a training group without a club: runners, a private squad
  | 'physio'          // physiotherapy practice
  | 'rehab'           // rehabilitation centre
  | 'university'
  | 'study';          // one approved research study

export type Role =
  | 'athlete' | 'guardian'
  | 'tester' | 'lab_admin'
  | 'coach'
  | 'admin' | 'staff'
  | 'clinician' | 'reception'
  | 'researcher' | 'coordinator';

export interface Account {
  id: ID;
  name: string;
  phone: string;           // verified contact (shown masked)
  email?: string;
  locale: 'en' | 'ar';
  verifiedAt?: ISODate;
  pushOff?: PushKind[];    // kinds of news this person does not want on the phone
}
export type PushKind = 'results' | 'booking' | 'access' | 'team';

export interface Workspace {
  id: ID;
  kind: WorkspaceKind;
  name: string;
  nameAr?: string;
  verifiedAt?: ISODate;
  parentId?: ID;           // a study belongs to a university
  sports?: string[];
}

/** An organisation's own look, on the pages it shares with Athlete 360° (see brand.ts). */
export interface OrgBrand {
  workspaceId: ID;
  colour?: string;         // #rrggbb
  logo?: string;           // small square picture, data:image/webp or png, made on the device by readLogo()
  plate?: string;          // #rrggbb behind the logo, when the logo would not show on the enamel
}

export interface Membership {
  id: ID;
  accountId: ID;
  workspaceId: ID;
  role: Role;
  status: 'active' | 'ended';
  start: ISODate;
  end?: ISODate;
}

export type Sex = 'F' | 'M';

export interface Athlete {
  id: ID;                  // internal stable id
  code: string;            // display code, e.g. A360-0125 (never authorises access)
  firstName: string;
  lastName: string;
  firstNameAr?: string;
  lastNameAr?: string;
  dob: ISODate;
  sex: Sex;
  sports: string[];
  dominance?: 'Right' | 'Left';
  createdAt: ISODate;
}

export interface Authority {
  id: ID;
  athleteId: ID;
  controllerAccountId: ID;
  relationship: 'self' | 'guardian';
  verifiedAt?: ISODate;    // pending until verified
  validUntil?: ISODate;    // e.g. the child's 18th birthday
  revokedAt?: ISODate;
}

export type InvitationPurpose =
  | 'claim_passport'       // provider invites an athlete or guardian to link or create a passport
  | 'affiliation'          // club, academy or school invites a passport to join
  | 'access_request'       // a professional asks the athlete for a grant
  | 'grant_offer'          // the athlete offers a grant to a professional
  | 'study'                // research coordinator invites a participant
  | 'staff';               // organisation invites a staff member

export interface Invitation {
  id: ID;
  purpose: InvitationPurpose;
  fromAccountId: ID;
  fromWorkspaceId: ID;
  recipientContact: string;     // phone or email; bound to a verified recipient on accept
  recipientAccountId?: ID;
  athleteId?: ID;
  grantId?: ID;                 // for access_request / grant_offer
  recipientName?: string;       // private links: the name as the sender typed it
  note?: string;
  role?: Role;                  // staff invitations: the role they get
  locationIds?: ID[];           // staff invitations: schedules they will be in charge of
  createdAt: ISODate;
  expiresAt: ISODate;
  status: 'pending' | 'accepted' | 'declined' | 'expired' | 'revoked';
  usedAt?: ISODate;
}

/** One link for a whole organisation or one of its teams, shared in a WhatsApp group. Its id is the address. */
export interface InviteLink { id: ID; workspaceId: ID; teamId?: ID; createdBy: ID; createdAt: ISODate; expiresAt: ISODate; endedAt?: ISODate }
/** Someone who opened a group link and asks to join. The organisation's office approves each name. */
export interface JoinRequest {
  id: ID; linkId: ID; workspaceId: ID; teamId?: ID; athleteId: ID; askedBy: ID; createdAt: ISODate;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
  decidedBy?: ID; decidedAt?: ISODate;
}

export interface Team {
  id: ID;
  workspaceId: ID;
  name: string;
  sport: string;
  ageGroup?: string;
  season?: string;
  coachAccountId?: ID;
}

export interface Affiliation {
  id: ID;
  athleteId: ID;
  workspaceId: ID;
  teamId?: ID;
  season?: string;
  start: ISODate;
  end?: ISODate;
  status: 'pending' | 'accepted' | 'declined' | 'ended';
}

export type GrantAction =
  | 'read'            // read the listed items
  | 'read_new_tests'  // also read tests published later (off by default)
  | 'write_goal'
  | 'write_training_note'
  | 'write_episode'   // clinical: record into the named episode
  | 'request_records';

export interface AccessGrant {
  id: ID;
  athleteId: ID;
  recipientAccountId: ID;
  recipientWorkspaceId: ID;
  role: Role;                 // the role the recipient acts in
  purpose: string;            // e.g. "Training block, spring 2027"
  itemIds: ID[];              // exact records covered
  requestedTypes?: RecordType[]; // what a professional asked for (they cannot see item labels before access)
  episodeId?: ID;             // clinical grants cover one episode
  actions: GrantAction[];
  start: ISODate;
  expiry: ISODate;
  approvedBy?: ID;            // account that approved (athlete or guardian)
  status: 'pending' | 'active' | 'revoked' | 'expired' | 'declined';
  revokedAt?: ISODate;
  onwardSharing: false;       // never allowed by default
}

export type RecordType =
  | 'test_result'      // lab measurement
  | 'report'           // full assessment report
  | 'goal'
  | 'training_note'
  | 'progress_update'
  | 'clinical_note'    // private working note
  | 'assessment'       // clinical assessment inside an episode
  | 'summary';         // released plain-language summary

export interface RecordValue {
  metric: string;       // key in METRICS
  value: number;
  side?: 'L' | 'R';
}

export interface PassportRecord {
  id: ID;
  label: string;           // short id shown to people, e.g. T9, S3
  athleteId: ID;
  type: RecordType;
  title: string;
  episodeId?: ID;
  authorAccountId: ID;
  workspaceId: ID;
  version: number;
  visibility: 'private' | 'published';
  date: ISODate;           // measured or written
  publishedAt?: ISODate;
  sport?: string;
  values?: RecordValue[];
  text?: string;
  source: 'lab' | 'self' | 'professional';
  device?: string;         // e.g. TecnoBody D-Wall
}

export interface Episode {
  id: ID;
  label: string;           // E7
  athleteId: ID;
  workspaceId: ID;
  clinicianAccountId: ID;
  title: string;
  openedAt: ISODate;
  closedAt?: ISODate;
  status: 'open' | 'closed';
}

export interface Location {
  id: ID;
  name: string;
  nameAr: string;
  area: string;
  areaAr: string;
  kind: 'lab' | 'mobile';
}

export interface Package {
  id: ID;
  name: string;
  nameAr: string;
  minutes: number;
  tests: number;
  priceEGP?: number;     // undefined = announced at launch
  description: string;
  descriptionAr: string;
}

export interface Slot {
  id: ID;
  locationId: ID;
  start: ISODate;        // UTC ISO
  minutes: number;
  capacity: number;
  booked: number;
  testingDayId?: ID;
  blocked?: boolean;     // falls in a blocked time
  manual?: boolean;      // added or changed by hand, so new weekly hours leave it alone
}

/** Weekly opening hours of one location. Slots are made from these. */
export interface ScheduleRule {
  locationId: ID;
  hours: Record<string, { from: string; to: string }>; // weekday 0 (Sunday) to 6; missing = closed
  slotMinutes: number;
  capacity: number;
  weeksAhead: number;
}
export interface ScheduleBlock { id: ID; locationId: ID; start: ISODate; end: ISODate; reason?: string; createdBy: ID; removedAt?: ISODate }
/** A person put in charge of one location's schedule by head office. */
export interface ScheduleManager { id: ID; accountId: ID; locationId: ID; givenBy: ID; start: ISODate; end?: ISODate }

export interface Booking {
  id: ID;
  athleteId: ID;
  bookedBy: ID;
  slotId: ID;
  packageId: ID;
  status: 'requested' | 'confirmed' | 'checked_in' | 'completed' | 'cancelled' | 'no_show';
  createdAt: ISODate;
  payment: 'pay_at_lab';
  safetyCheckDone: boolean;
}

export interface TestingDay {
  id: ID;
  workspaceId: ID;         // host organisation (school, club, academy) or the lab
  title: string;
  date: ISODate;
  locationId: ID;
  participants: ID[];      // athlete ids approved to attend
  status: 'planned' | 'running' | 'done';
}

/** What people read before they join a study: the parts Apple's guideline 5.1.3 lists. */
export type StudyPart = 'purpose' | 'steps' | 'risks' | 'benefits' | 'privacy' | 'contact' | 'ethics';
export type StudyText = Record<StudyPart, string>;

export interface Study {
  id: ID;
  workspaceId: ID;         // the study workspace
  universityId: ID;
  title: string;
  question: string;
  variables: string[];     // metric keys approved for collection
  visits: number;
  protocolVersion: string;
  approvalFrom: ISODate;
  approvalTo: ISODate;
  status: 'draft' | 'under_review' | 'approved' | 'collecting' | 'closed';
  targetSample: number;
  info: { en?: StudyText; ar?: StudyText }; // written by the coordinator, in one language or both
}

export interface StudyEnrollment {
  id: ID;
  studyId: ID;
  participantCode: string; // the only identifier researchers see
  consentVersion: string;
  status: 'invited' | 'enrolled' | 'withdrawn' | 'completed';
}

// Kept separate and restricted to coordinators.
export interface StudyIdentityLink {
  enrollmentId: ID;
  athleteId: ID;
}

export interface StudyObservation {
  id: ID;
  enrollmentId: ID;
  visit: number;
  metric: string;
  value?: number;          // undefined = missing
}

export interface Consent {
  id: ID;
  subjectAthleteId: ID;
  givenBy: ID;
  purpose: 'testing' | 'data_processing' | 'research_contact' | 'marketing' | 'photos';
  version: string;
  grantedAt?: ISODate;
  withdrawnAt?: ISODate;
}

export interface AuditEvent {
  id: ID;
  at: ISODate;
  actorAccountId: ID;
  workspaceId?: ID;
  action:
    | 'view' | 'export' | 'download' | 'approve' | 'decline' | 'create' | 'update'
    | 'publish' | 'revoke' | 'invite' | 'accept' | 'sign_in' | 'check_in' | 'import' | 'deny' | 'send'
    | 'report' | 'block' | 'delete';
  targetType: string;
  targetId: ID;
  athleteId?: ID;
  outcome: 'ok' | 'denied';
  reason?: string;
}

export interface Notification {
  id: ID;
  accountId: ID;
  at: ISODate;
  text: string;
  textAr: string;
  read: boolean;
  link?: string;
  fromAccountId?: ID;      // who caused it and which passport it is about: deleted together with them
  athleteId?: ID;          // (the database keeps these two to itself)
}

/** Someone this account does not want to hear from. The blocked person is not told. */
export interface AccountBlock { id: ID; accountId: ID; blockedAccountId: ID; createdAt: ISODate }

/** "Report": a person tells head office that something another person sent or wrote is not right. */
export interface ContentReport {
  id: ID;
  reporterAccountId: ID;
  reportedAccountId: ID;
  targetType: 'record' | 'invitation';
  targetId: ID;
  athleteId?: ID;
  content: string;         // what it said when it was reported
  reason: 'wrong' | 'offensive' | 'spam' | 'other';
  note?: string;
  createdAt: ISODate;
  closedAt?: ISODate;
  outcome?: 'kept' | 'removed';
}

export interface DB {
  accounts: Account[];
  workspaces: Workspace[];
  memberships: Membership[];
  athletes: Athlete[];
  authorities: Authority[];
  invitations: Invitation[];
  inviteLinks: InviteLink[];
  joinRequests: JoinRequest[];
  teams: Team[];
  affiliations: Affiliation[];
  grants: AccessGrant[];
  records: PassportRecord[];
  episodes: Episode[];
  locations: Location[];
  packages: Package[];
  slots: Slot[];
  scheduleRules: ScheduleRule[];
  scheduleBlocks: ScheduleBlock[];
  scheduleManagers: ScheduleManager[];
  bookings: Booking[];
  testingDays: TestingDay[];
  studies: Study[];
  enrollments: StudyEnrollment[];
  identityLinks: StudyIdentityLink[];
  observations: StudyObservation[];
  consents: Consent[];
  audit: AuditEvent[];
  notifications: Notification[];
  accountBlocks: AccountBlock[];
  contentReports: ContentReport[];
  brands: OrgBrand[];      // preview only: the live app asks for one at a time (store.brandOf)
  seq: number;             // next athlete code number
}
