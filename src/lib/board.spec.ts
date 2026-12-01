import { describe, expect, test } from 'bun:test'
import {
    boardColumns,
    boardOrder,
    boardProjects,
    chooseBoard,
    NO_STATUS,
    planMove,
    revertMove,
    workflowColumn,
    workflowColumns,
    type WorkflowColumn
} from './board'
import type { Item, Project, ProjectLink } from './types'

function item(id: number, links?: ProjectLink[]): Item {
    return {
        id,
        node_id: `N${id}`,
        number: id,
        title: `#${id}`,
        html_url: '',
        repo: 'o/r',
        type: 'issue',
        state: 'open',
        draft: false,
        labels: [],
        author: null,
        assignees: [],
        comments: 0,
        reactions: 0,
        created_at: '',
        updated_at: '',
        milestone: null,
        projects: links
    }
}

const link = (projectId: string, status: string | null, title = projectId): ProjectLink => ({
    projectId,
    itemId: `PI-${projectId}-${status ?? 'none'}`,
    title,
    status
})

const roadmap: Project = {
    id: 'P1',
    title: 'Roadmap',
    number: 1,
    owner: 'acme',
    url: 'https://github.com/orgs/acme/projects/1',
    status: {
        fieldId: 'F1',
        options: [
            { id: 'o-todo', name: 'Todo' },
            { id: 'o-doing', name: 'In progress' },
            { id: 'o-done', name: 'Done' }
        ]
    }
}

describe('boardProjects', () => {
    test('projects of the items, with counts, most items first, then by title', () => {
        const items = [
            item(1, [link('P1', 'Todo', 'Roadmap'), link('P2', null, 'Bugs')]),
            item(2, [link('P1', 'Done', 'Roadmap')]),
            item(3, [link('P3', null, 'Alpha')]),
            item(4, []),
            item(5)
        ]
        expect(boardProjects(items)).toEqual([
            { id: 'P1', title: 'Roadmap', count: 2 },
            { id: 'P3', title: 'Alpha', count: 1 },
            { id: 'P2', title: 'Bugs', count: 1 }
        ])
    })
})

describe('chooseBoard', () => {
    const list = [
        { id: 'P1', title: 'Roadmap', count: 2 },
        { id: 'P2', title: 'Bugs', count: 1 }
    ]
    const ok = {
        viewer: true as boolean | null,
        projectsAvailable: true as boolean | null,
        loading: false
    }
    const linked = [item(1, [link('P2', null, 'Bugs')])]

    test("'' is the Workflow board, anonymous or not", () => {
        expect(chooseBoard(list, '', [], ok)).toEqual({ kind: 'workflow' })
        expect(chooseBoard([], '', [], { ...ok, viewer: false, projectsAvailable: null })).toEqual({
            kind: 'workflow'
        })
    })
    test('a project the shown items are in', () => {
        expect(chooseBoard(list, 'P2', linked, ok)).toEqual({ kind: 'project', project: list[1]! })
    })
    test('a project that is gone falls back to the Workflow board', () => {
        expect(chooseBoard(list, 'gone', linked, ok)).toEqual({ kind: 'workflow' })
    })
    test('a project, anonymous or without the Projects permission: needs projects', () => {
        for (const ctx of [
            { ...ok, viewer: false },
            { ...ok, projectsAvailable: false }
        ])
            expect(chooseBoard(list, 'P1', linked, ctx)).toEqual({ kind: 'needs-projects' })
    })
    test('a project while the viewer, the permission or memberships are loading', () => {
        expect(chooseBoard([], 'P1', [], { ...ok, viewer: null })).toEqual({ kind: 'loading' })
        expect(chooseBoard([], 'P1', [item(1)], { ...ok, projectsAvailable: null })).toEqual({
            kind: 'loading'
        })
        expect(chooseBoard([], 'P1', [item(1)], { ...ok, loading: true })).toEqual({
            kind: 'loading'
        })
        // Memberships known, the project is not among them: Workflow.
        expect(chooseBoard([], 'P1', [item(1, [])], { ...ok, loading: true })).toEqual({
            kind: 'workflow'
        })
    })
})

describe('workflowColumns', () => {
    const issue = (id: number, over: Partial<Item> = {}): Item => ({ ...item(id), ...over })
    const pr = (id: number, over: Partial<Item> = {}): Item => issue(id, { type: 'pr', ...over })
    const review = (r: NonNullable<Item['pr']>['review']) => ({
        review: r,
        checks: 'none' as const,
        mergeable: 'unknown' as const,
        reviewRequests: [],
        for: ''
    })
    const someone = { login: 'a', avatar_url: '', html_url: '' }
    const bug = { name: 'bug', color: 'f00', description: null }

    test('each item in the first column that matches', () => {
        const cases: Array<[Item, WorkflowColumn]> = [
            [issue(1, { state: 'closed', assignees: [someone] }), 'Done'],
            [pr(2, { state: 'closed', draft: true }), 'Done'],
            [pr(3, { draft: true, pr: review('approved') }), 'Draft'],
            [pr(4, { pr: review('changes_requested') }), 'Changes requested'],
            [pr(5, { pr: review('approved') }), 'Approved'],
            [pr(6, { pr: review('review_required') }), 'In review'],
            [pr(7), 'In review'],
            [issue(8, { assignees: [someone], labels: [bug] }), 'In progress'],
            [issue(9), 'Needs triage'],
            [issue(10, { labels: [bug] }), 'To do']
        ]
        for (const [i, name] of cases) expect([i.id, workflowColumn(i)]).toEqual([i.id, name])
    })

    test('columns in workflow order, empty ones hidden, items kept in their order', () => {
        const items = [
            pr(1, { pr: review('approved') }),
            issue(2),
            issue(3, { labels: [bug] }),
            issue(4),
            pr(5)
        ]
        const cols = workflowColumns(items)
        expect(
            cols.map((c) => [c.name, c.droppable, c.optionId, c.items.map((i) => i.id)])
        ).toEqual([
            ['Needs triage', false, null, [2, 4]],
            ['To do', false, null, [3]],
            ['In review', false, null, [5]],
            ['Approved', false, null, [1]]
        ])
        expect(workflowColumns([])).toEqual([])
    })
})

describe('boardColumns', () => {
    test('No status first, then the options in their order, empty ones included', () => {
        const items = [
            item(1, [link('P1', 'Done')]),
            item(2, [link('P1', null)]),
            item(3, [link('P2', 'Todo')]),
            item(4, [link('P1', 'Done')])
        ]
        const cols = boardColumns(items, 'P1', roadmap)
        expect(
            cols.map((c) => [c.name, c.optionId, c.droppable, c.items.map((i) => i.id)])
        ).toEqual([
            ['No status', null, true, [2]],
            ['Todo', 'o-todo', true, []],
            ['In progress', 'o-doing', true, []],
            ['Done', 'o-done', true, [1, 4]]
        ])
        expect(cols[0]!.key).toBe(NO_STATUS)
    })

    test('a status missing from the options is an extra column, not a drop target', () => {
        const cols = boardColumns([item(1, [link('P1', 'Archived')])], 'P1', roadmap)
        expect(cols.at(-1)).toMatchObject({ name: 'Archived', optionId: null, droppable: false })
        expect(cols.at(-1)!.items.map((i) => i.id)).toEqual([1])
    })

    test('without options: columns from the statuses on the items, first seen, no drop', () => {
        const items = [
            item(1, [link('P1', 'Doing')]),
            item(2, [link('P1', 'Todo')]),
            item(3, [link('P1', 'Doing')])
        ]
        for (const project of [null, { ...roadmap, status: null }]) {
            const cols = boardColumns(items, 'P1', project)
            expect(cols.map((c) => [c.name, c.droppable, c.items.length])).toEqual([
                ['No status', false, 0],
                ['Doing', false, 2],
                ['Todo', false, 1]
            ])
        }
    })
})

describe('boardOrder', () => {
    test('columns left to right, top to bottom', () => {
        const items = [
            item(1, [link('P1', 'Done')]),
            item(2, [link('P1', 'Todo')]),
            item(3, [link('P1', null)])
        ]
        expect(boardOrder(boardColumns(items, 'P1', roadmap))).toEqual([3, 2, 1])
    })
})

describe('planMove', () => {
    const it1 = item(1, [link('P2', 'x'), link('P1', 'Todo')])
    const cols = boardColumns([it1], 'P1', roadmap)
    const col = (name: string) => cols.find((c) => c.name === name)!

    test('to another column: the option to set and the optimistic patch', () => {
        const move = planMove(it1, 'P1', col('Done'), roadmap)
        expect(move).toMatchObject({
            projectId: 'P1',
            itemId: 'PI-P1-Todo',
            fieldId: 'F1',
            optionId: 'o-done'
        })
        expect(move!.patch.projects).toEqual([
            link('P2', 'x'),
            { ...link('P1', 'Todo'), status: 'Done' }
        ])
        expect(move).toMatchObject({ from: 'Todo', to: 'Done' })
    })

    test('to No status: clears the field', () => {
        const move = planMove(it1, 'P1', col('No status'), roadmap)
        expect(move).toMatchObject({ optionId: null })
        expect(move!.patch.projects![1]!.status).toBeNull()
    })

    test('nothing to do: same column, not a drop target, not in the project, no options', () => {
        expect(planMove(it1, 'P1', col('Todo'), roadmap)).toBeNull()
        const extra = { ...col('Done'), droppable: false }
        expect(planMove(it1, 'P1', extra, roadmap)).toBeNull()
        expect(planMove(item(2, []), 'P1', col('Done'), roadmap)).toBeNull()
        expect(planMove(it1, 'P1', col('Done'), { ...roadmap, status: null })).toBeNull()
    })
})

describe('revertMove', () => {
    const it1 = item(1, [link('P2', 'x'), link('P1', 'Todo')])
    const cols = boardColumns([it1], 'P1', roadmap)
    const col = (name: string) => cols.find((c) => c.name === name)!
    const toDoing = planMove(it1, 'P1', col('In progress'), roadmap)!
    const moved = { ...it1, ...toDoing.patch }

    test('a refused move goes back to the last Status GitHub accepted', () => {
        expect(revertMove(moved, toDoing, 'Todo')!.projects).toEqual(it1.projects)
        expect(revertMove(moved, toDoing, null)!.projects![1]!.status).toBeNull()
    })

    test('a newer move already changed the card: it stays', () => {
        const toDone = planMove(moved, 'P1', col('Done'), roadmap)!
        expect(revertMove({ ...moved, ...toDone.patch }, toDoing, 'Todo')).toBeNull()
    })

    test('the item is gone or left the project: nothing to undo', () => {
        expect(revertMove(undefined, toDoing, 'Todo')).toBeNull()
        expect(revertMove({ ...it1, projects: [] }, toDoing, 'Todo')).toBeNull()
    })
})
