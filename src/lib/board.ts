import type { Item, Project, ProjectLink } from './types'

/**
 * The board: the shown items of one GitHub Project (v2), in one column per option of the
 * project's Status field, after a "No status" column. Items in another project or in none
 * are not on it.
 */

/** Key of the column for items without a Status. Option names are never empty. */
export const NO_STATUS = ''

/** A project the shown items belong to, with how many of them. */
export interface BoardProject {
    id: string
    title: string
    count: number
}

export interface BoardColumn {
    /** The Status name, or NO_STATUS. */
    key: string
    name: string
    /** The Status option to set on a drop; null for No status and for unknown options. */
    optionId: string | null
    /** A card may be dropped here: the project's options are known and this is one of them. */
    droppable: boolean
    items: Item[]
}

/** A Status change to send to GitHub, with the optimistic patch and the one that undoes it. */
export interface BoardMove {
    projectId: string
    itemId: string
    fieldId: string
    /** null clears the Status. */
    optionId: string | null
    /** The Status before and after the move (null: none). */
    from: string | null
    to: string | null
    patch: Pick<Item, 'projects'>
}

export function projectLink(item: Item, projectId: string): ProjectLink | undefined {
    return item.projects?.find((l) => l.projectId === projectId)
}

/** The projects the items belong to, most items first, then by title. */
export function boardProjects(items: Item[]): BoardProject[] {
    const byId = new Map<string, BoardProject>()
    for (const item of items)
        for (const l of item.projects ?? []) {
            const p = byId.get(l.projectId)
            if (p) p.count++
            else byId.set(l.projectId, { id: l.projectId, title: l.title, count: 1 })
        }
    return Array.from(byId.values()).sort(
        (a, b) => b.count - a.count || a.title.localeCompare(b.title)
    )
}

/** The wanted project if present, else (automatic or gone) the one with the most items. */
export function chooseProject(projects: BoardProject[], wanted: string): BoardProject | null {
    return projects.find((p) => p.id === wanted) ?? projects[0] ?? null
}

/**
 * The columns of a project, items kept in their given order. With the project's Status
 * options, one droppable column per option; without, the Status names found on the items, in
 * first-seen order, none droppable. A Status that is not an option gets an extra column.
 */
export function boardColumns(
    items: Item[],
    projectId: string,
    project?: Project | null
): BoardColumn[] {
    const options = project?.id === projectId ? (project.status?.options ?? null) : null
    const columns = new Map<string, BoardColumn>()
    columns.set(NO_STATUS, {
        key: NO_STATUS,
        name: 'No status',
        optionId: null,
        droppable: options !== null,
        items: []
    })
    for (const o of options ?? [])
        columns.set(o.name, {
            key: o.name,
            name: o.name,
            optionId: o.id,
            droppable: true,
            items: []
        })
    for (const item of items) {
        const link = projectLink(item, projectId)
        if (!link) continue
        const key = link.status ?? NO_STATUS
        let column = columns.get(key)
        if (!column) {
            column = { key, name: key, optionId: null, droppable: false, items: [] }
            columns.set(key, column)
        }
        column.items.push(item)
    }
    return Array.from(columns.values())
}

/** Item ids in display order: columns left to right, top to bottom. */
export function boardOrder(columns: BoardColumn[]): number[] {
    return columns.flatMap((c) => c.items.map((i) => i.id))
}

/** What dropping the item on a column does; null when nothing should happen. */
export function planMove(
    item: Item,
    projectId: string,
    to: BoardColumn,
    project: Project | null | undefined
): BoardMove | null {
    const link = projectLink(item, projectId)
    const field = project?.id === projectId ? project.status : null
    if (!link || !field || !to.droppable) return null
    if ((link.status ?? NO_STATUS) === to.key) return null
    const status = to.optionId === null ? null : to.name
    const links = item.projects ?? []
    return {
        projectId,
        itemId: link.itemId,
        fieldId: field.fieldId,
        optionId: to.optionId,
        from: link.status,
        to: status,
        patch: { projects: links.map((l) => (l === link ? { ...l, status } : l)) }
    }
}

/**
 * Undo a move GitHub refused: back to `confirmed`, the last Status GitHub accepted for the
 * link. Only while the card still shows this move's Status: a newer move wins, and is undone
 * by its own failure if it fails too. null when there is nothing to undo.
 */
export function revertMove(
    current: Item | undefined,
    move: BoardMove,
    confirmed: string | null
): Pick<Item, 'projects'> | null {
    const link = current?.projects?.find((l) => l.itemId === move.itemId)
    if (!current?.projects || !link || link.status !== move.to) return null
    return {
        projects: current.projects.map((l) => (l === link ? { ...l, status: confirmed } : l))
    }
}

export type BoardState = 'needs-projects' | 'loading' | 'empty' | 'ready'

/** What the board can show for these items. */
export function boardState(
    items: Item[],
    ctx: { viewer: boolean; projectsAvailable: boolean | null; loading: boolean }
): BoardState {
    if (!ctx.viewer || ctx.projectsAvailable === false) return 'needs-projects'
    if (items.some((i) => i.projects && i.projects.length > 0)) return 'ready'
    if (ctx.projectsAvailable === null) return 'loading'
    if (ctx.loading && items.some((i) => i.projects === undefined)) return 'loading'
    return 'empty'
}
