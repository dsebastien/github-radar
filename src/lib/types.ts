export type SourceKind = 'user' | 'org' | 'repo'

/** A place to look for items: a user, an organization, or a single repository. */
export interface Source {
    kind: SourceKind
    /** `login` for users and orgs, `owner/name` for repos */
    value: string
}

export interface Label {
    name: string
    color: string
    description: string | null
}

export interface Actor {
    login: string
    avatar_url: string
    html_url: string
    /** GitHub says this account is a Bot (GitHub App). */
    bot?: boolean
}

export type ItemType = 'issue' | 'pr'
export type ItemState = 'open' | 'closed'

export type ReviewState = 'approved' | 'changes_requested' | 'review_required' | 'none'
export type ChecksState = 'success' | 'failure' | 'pending' | 'none'
export type MergeableState = 'mergeable' | 'conflicting' | 'unknown'

/** Review and CI state of a pull request, from the GraphQL enrichment (logged in only). */
export interface PrDetails {
    review: ReviewState
    checks: ChecksState
    mergeable: MergeableState
    /** Logins of the users whose review is requested (teams are not listed). */
    reviewRequests: string[]
    /** The item's `updated_at` when this was fetched: a newer item needs fresh details. */
    for: string
}

/** An item's membership in a GitHub Project (v2), with its Status field value. */
export interface ProjectLink {
    projectId: string
    /** The project item id (not the issue's), needed to set fields. */
    itemId: string
    title: string
    status: string | null
}

/** A GitHub Project (v2) the viewer can add items to, with its Status field options. */
export interface Project {
    id: string
    title: string
    number: number
    owner: string
    url: string
    /** The single-select "Status" field, when the project has one. */
    status: { fieldId: string; options: Array<{ id: string; name: string }> } | null
}

/** An issue or a pull request, normalized from the GitHub Search API. */
export interface Item {
    id: number
    /** GraphQL node id, used to enrich items in batches. */
    node_id: string
    number: number
    title: string
    html_url: string
    repo: string
    type: ItemType
    state: ItemState
    draft: boolean
    labels: Label[]
    author: Actor | null
    assignees: Actor[]
    comments: number
    reactions: number
    created_at: string
    updated_at: string
    milestone: string | null
    /** Pull requests only, once enriched. */
    pr?: PrDetails
    /** Project memberships, once enriched (logged in with the Projects permission). */
    projects?: ProjectLink[]
    /** When `projects` was fetched (epoch ms) and for which `updated_at`. */
    projectsAt?: number
    projectsFor?: string
}

export interface Viewer {
    login: string
    avatar_url: string
    html_url: string
    name: string | null
    orgs: string[]
}

/** Why an issue is closed; pull requests have no reason. */
export type CloseReason = 'completed' | 'not_planned'

export type TypeFilter = 'all' | 'issue' | 'pr'
export type StateFilter = 'open' | 'closed' | 'all'
export type SortKey = 'updated' | 'created' | 'comments' | 'title'
export type GroupKey = 'none' | 'repo' | 'author'
/** How the shown items are laid out: a list, or a board of one project's Status columns. */
export type Layout = 'list' | 'board'
export type MineFilter =
    'any' | 'assigned' | 'authored' | 'involved' | 'mentioned' | 'review-requested' | 'commented'
export type ReviewFilter =
    | 'any'
    | 'needs-my-review'
    | 'review-required'
    | 'approved'
    | 'changes-requested'
    | 'failing'
    | 'ready'
export type AttentionFilter = 'any' | 'stale' | 'dormant' | 'unlabeled' | 'unassigned' | 'draft'

export interface Filters {
    text: string
    type: TypeFilter
    state: StateFilter
    labels: string[]
    repos: string[]
    /**
     * `repos` names the repositories to leave out, not the ones to keep: every other repository
     * shows, also one that gets its first item later. Set by "Select all" in the Repos filter.
     */
    reposExcluded: boolean
    authors: string[]
    /**
     * `authors` names the authors to leave out, not the ones to keep: every other author shows,
     * also one who opens an item later. Set by "Everyone but me" in the Authors filter.
     */
    authorsExcluded: boolean
    assignees: string[]
    /** Milestone titles (matched across repositories), or NO_MILESTONE. */
    milestones: string[]
    /** Project ids, or NO_PROJECT. */
    projects: string[]
    mine: MineFilter
    attention: AttentionFilter
    hideDrafts: boolean
    /** Hide items opened by bots (see isBot). */
    hideBots: boolean
    /** Hide items of archived repositories (see RepoInfo). */
    hideArchived: boolean
    /** Hide items of dormant repositories: nothing pushed for DORMANT_DAYS (see RepoInfo). */
    hideDormant: boolean
    /** Only items created or updated since the last visit. */
    onlyNew: boolean
    /** Pull request review and CI state; items that are not enriched PRs never match. */
    review: ReviewFilter
    /** Source keys (see sourceKey) whose items are hidden. */
    hiddenSources: string[]
    sort: SortKey
    group: GroupKey
    layout: Layout
    /** The board's column source: '' for the Workflow columns, else a project id. */
    board: string
}

export const DEFAULT_FILTERS: Filters = {
    text: '',
    type: 'all',
    state: 'open',
    labels: [],
    repos: [],
    reposExcluded: false,
    authors: [],
    authorsExcluded: false,
    assignees: [],
    milestones: [],
    projects: [],
    mine: 'any',
    attention: 'any',
    hideDrafts: true,
    hideBots: true,
    hideArchived: true,
    hideDormant: true,
    onlyNew: false,
    review: 'any',
    hiddenSources: [],
    sort: 'updated',
    group: 'none',
    layout: 'list',
    board: ''
}

/** Milestone filter value for items without a milestone. */
export const NO_MILESTONE = '(none)'
/** Project filter value for items in no project. */
export const NO_PROJECT = '(none)'

/**
 * Item ids the viewer is involved in beyond authoring and assignment, from dedicated searches
 * (`mentions:@me`, `review-requested:@me`, `commenter:@me`). Logged in only.
 */
export interface Involvement {
    mentioned: number[]
    reviewRequested: number[]
    commented: number[]
}

export interface Settings {
    /** When logged in, also search the viewer's own account and every org they belong to. */
    includeMine: boolean
    /** Auto refresh interval in minutes, 0 = off. */
    refreshMinutes: number
}

export const DEFAULT_SETTINGS: Settings = {
    includeMine: true,
    refreshMinutes: 15
}

export interface RateLimit {
    /** GitHub's budget this applies to: core, search, graphql… */
    resource: string
    limit: number
    remaining: number
    resetAt: number
}

export interface Comment {
    id: number
    author: Actor | null
    body_html: string
    created_at: string
    html_url: string
}

export interface ItemDetail {
    body_html: string
    viewerReacted: boolean
    comments: Comment[]
}

export interface Milestone {
    number: number
    title: string
    due_on: string | null
}

/** What GitHub says about a repository that items do not carry, from the owner repo lists. */
export interface RepoInfo {
    archived: boolean
    /** Last push to any branch, null for an empty repository. */
    pushedAt: string | null
    /**
     * Last commit on the default branch (logged in only): null when there is none, missing
     * until fetched. Preferred over `pushedAt`, which bot branches keep bumping.
     */
    lastCommitAt?: string | null
}

export interface RepoLabel {
    name: string
    color: string
    description: string | null
}
