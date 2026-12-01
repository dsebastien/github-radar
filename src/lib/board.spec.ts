import { describe, expect, test } from 'bun:test'
import {
    boardColumns,
    boardOrder,
    boardProjects,
    boardState,
    chooseProject,
    NO_STATUS,
    planMove,
    revertMove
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

describe('chooseProject', () => {
    const list = [
        { id: 'P1', title: 'Roadmap', count: 2 },
        { id: 'P2', title: 'Bugs', count: 1 }
    ]
    test('the chosen project when it is present', () => {
        expect(chooseProject(list, 'P2')?.id).toBe('P2')
    })
    test('automatic, or a project that is gone: the one with the most items', () => {
        expect(chooseProject(list, '')?.id).toBe('P1')
        expect(chooseProject(list, 'gone')?.id).toBe('P1')
    })
    test('no project at all', () => {
        expect(chooseProject([], '')).toBeNull()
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

describe('boardState', () => {
    const base = { viewer: true, projectsAvailable: true as boolean | null, loading: false }
    test('anonymous or no Projects permission: needs a login', () => {
        expect(boardState([], { ...base, viewer: false })).toBe('needs-projects')
        expect(boardState([], { ...base, projectsAvailable: false })).toBe('needs-projects')
    })
    test('permission unknown, or memberships still loading: loading', () => {
        expect(boardState([item(1)], { ...base, projectsAvailable: null })).toBe('loading')
        expect(boardState([item(1)], { ...base, loading: true })).toBe('loading')
    })
    test('memberships known from the cache show while the permission is checked', () => {
        const items = [item(1, [link('P1', null)])]
        expect(boardState(items, { ...base, projectsAvailable: null })).toBe('ready')
    })
    test('no item in any project', () => {
        expect(boardState([item(1, []), item(2)], base)).toBe('empty')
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
