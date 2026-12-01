import { expect, test, type Page, type Route } from '@playwright/test'

const issue = (id: number, title: string) => ({
    id,
    node_id: `N${id}`,
    number: id,
    title,
    html_url: `https://github.com/acme/widgets/issues/${id}`,
    repository_url: 'https://api.github.com/repos/acme/widgets',
    state: 'open',
    draft: false,
    labels: id === 1 ? [{ name: 'bug', color: 'd73a4a', description: null }] : [],
    // #4 is by someone else, for the author filter.
    user: {
        login: id === 4 ? 'bob' : 'alice',
        avatar_url: 'https://example.invalid/a.png',
        html_url: ''
    },
    assignees: [],
    comments: id,
    reactions: { total_count: 0 },
    created_at: '2026-09-01T00:00:00Z',
    updated_at: `2026-09-2${id}T00:00:00Z`,
    milestone: null
})

const ISSUES = [
    issue(1, 'Crash on startup'),
    issue(2, 'Add dark mode'),
    issue(3, 'Document the plugin API'),
    issue(4, 'Not in any project')
]
/** Project item id and Status per issue node id; #4 is in no project. */
const STATUS: Record<string, string | null> = { N1: 'Todo', N2: 'Todo', N3: 'Done' }

const PROJECT = {
    id: 'P1',
    title: 'Roadmap',
    number: 1,
    url: 'https://github.com/orgs/acme/projects/1',
    closed: false,
    owner: { login: 'acme' },
    field: {
        id: 'F1',
        options: [
            { id: 'o-todo', name: 'Todo' },
            { id: 'o-doing', name: 'In progress' },
            { id: 'o-done', name: 'Done' }
        ]
    }
}

/** A fake api.github.com for a logged-in viewer whose items are in one project. */
async function mockGitHub(
    page: Page,
    mutations: Array<Record<string, unknown>>,
    { refuse = false } = {}
) {
    await page.route('https://api.github.com/**', async (route: Route) => {
        const request = route.request()
        const url = new URL(request.url())
        const json = (body: unknown) =>
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                headers: {
                    'access-control-allow-origin': '*',
                    'access-control-allow-headers': '*',
                    'access-control-expose-headers': '*'
                },
                body: JSON.stringify(body)
            })
        if (request.method() === 'OPTIONS') return json({})
        if (url.pathname === '/user')
            return json({ login: 'alice', avatar_url: '', html_url: '', name: 'Alice' })
        if (url.pathname === '/user/orgs') return json([])
        if (url.pathname.endsWith('/repos')) return json([])
        if (url.pathname === '/search/issues') {
            const q = url.searchParams.get('q') ?? ''
            const items = q.includes('@me') || q.includes('is:pull-request') ? [] : ISSUES
            return json({ total_count: items.length, items })
        }
        if (url.pathname === '/graphql') {
            const { query, variables } = request.postDataJSON() as {
                query: string
                variables: Record<string, unknown>
            }
            if (query.startsWith('mutation')) {
                mutations.push(variables)
                if (refuse)
                    return json({
                        data: null,
                        errors: [{ message: 'Resource not accessible by personal access token' }]
                    })
                return json({ data: { updateProjectV2ItemFieldValue: { projectV2Item: {} } } })
            }
            if (query.includes('projectItems')) {
                const ids = variables['ids'] as string[]
                return json({
                    data: {
                        nodes: ids.map((id) => ({
                            id,
                            projectItems: {
                                nodes:
                                    id in STATUS
                                        ? [
                                              {
                                                  id: `PI-${id}`,
                                                  project: { id: 'P1', title: 'Roadmap' },
                                                  fieldValueByName: STATUS[id]
                                                      ? { name: STATUS[id] }
                                                      : null
                                              }
                                          ]
                                        : []
                            }
                        }))
                    }
                })
            }
            if (query.includes('projectsV2(first: 1)'))
                return json({
                    data: {
                        repositoryOwner: { projectsV2: { totalCount: 1, nodes: [{ id: 'P1' }] } }
                    }
                })
            if (query.includes('projectsV2(first: 50'))
                return json({
                    data: {
                        repositoryOwner: {
                            projectsV2: { nodes: variables['login'] === 'acme' ? [PROJECT] : [] }
                        }
                    }
                })
            return json({ data: { nodes: [] } })
        }
        return route.fulfill({ status: 404, body: '{}' })
    })
}

test('lays out the items of a project in Status columns and moves a card', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const mutations: Array<Record<string, unknown>> = []
    await mockGitHub(page, mutations)
    await page.addInitScript(() => {
        if (!localStorage.getItem('github-radar:token'))
            localStorage.setItem('github-radar:token', JSON.stringify('ghp_test'))
    })
    await page.setViewportSize({ width: 1600, height: 900 })

    await page.goto('/?sources=org:acme')
    await expect(page.locator('article')).toHaveCount(4)

    await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Board' }).click()
    const board = page.getByRole('region', { name: 'Board' })
    const column = (name: string) => board.locator(`[data-column="${name}"]`)
    // The Workflow board first; the project is picked from the list of the items' projects.
    const picker = page.locator('#board-project')
    await expect(picker).toHaveValue('')
    await expect(picker.locator('option[value="P1"]')).toHaveText('▦ Roadmap (3)')
    await picker.selectOption('P1')
    await expect(board.getByRole('group')).toHaveCount(4)
    await expect(board.getByRole('group', { name: 'No status, 0 items' })).toBeVisible()
    await expect(board.getByRole('group', { name: 'Todo, 2 items' })).toBeVisible()
    await expect(board.getByRole('group', { name: 'In progress, 0 items' })).toBeVisible()
    await expect(board.getByRole('group', { name: 'Done, 1 item' })).toBeVisible()
    // Items outside the project are not on the board; the group control does not apply.
    await expect(board.locator('article')).toHaveCount(3)
    // The column says the Status: the card does not repeat the board's project.
    await expect(board.locator('article').first()).not.toContainText('Roadmap')
    await expect(page.getByRole('button', { name: 'Group by', exact: true })).toBeHidden()
    await expect(page.locator('#board-project')).toHaveValue('P1')
    await expect(board.getByRole('link', { name: 'Open on GitHub' })).toHaveAttribute(
        'href',
        PROJECT.url
    )

    // Drag "Crash on startup" from Todo to In progress: the Status is set on GitHub.
    await column('Todo')
        .locator('article', { hasText: 'Crash on startup' })
        .dragTo(column('In progress'))
    await expect(column('In progress').locator('article')).toContainText('Crash on startup')
    await expect(board.getByRole('group', { name: 'Todo, 1 item' })).toBeVisible()
    expect(mutations).toEqual([{ p: 'P1', i: 'PI-N1', f: 'F1', o: 'o-doing' }])

    // The layout is part of the view: it survives a reload.
    await page.reload()
    await expect(page.getByRole('region', { name: 'Board' })).toBeVisible()

    expect(errors).toEqual([])
})

test('a move GitHub refuses goes back, with a message', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const mutations: Array<Record<string, unknown>> = []
    await mockGitHub(page, mutations, { refuse: true })
    await page.addInitScript(() => {
        if (!localStorage.getItem('github-radar:token'))
            localStorage.setItem('github-radar:token', JSON.stringify('ghp_test'))
    })
    await page.setViewportSize({ width: 1600, height: 900 })

    await page.goto('/?sources=org:acme&layout=board&board=P1')
    const board = page.getByRole('region', { name: 'Board' })
    const column = (name: string) => board.locator(`[data-column="${name}"]`)
    await expect(board.getByRole('group', { name: 'Todo, 2 items' })).toBeVisible()
    // The Status options are loaded: cards can be dragged.
    await expect(column('Todo').locator('[draggable="true"]').first()).toBeVisible()

    await column('Todo')
        .locator('article', { hasText: 'Crash on startup' })
        .dragTo(column('No status'))
    await expect(page.getByRole('status')).toContainText('so it moved back')
    await expect(page.getByRole('status')).toContainText('Resource not accessible')
    expect(mutations).toEqual([{ p: 'P1', i: 'PI-N1', f: 'F1' }])
    await expect(board.getByRole('group', { name: 'Todo, 2 items' })).toBeVisible()
    await expect(board.getByRole('group', { name: 'No status, 0 items' })).toBeVisible()
    await expect(column('Todo').locator('article', { hasText: 'Crash on startup' })).toBeVisible()

    expect(errors).toEqual([])
})

test('the Authors filter shows everyone but me in one click', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await mockGitHub(page, [])
    await page.addInitScript(() => {
        if (!localStorage.getItem('github-radar:token'))
            localStorage.setItem('github-radar:token', JSON.stringify('ghp_test'))
    })
    await page.goto('/?sources=org:acme')
    const cards = page.locator('article')
    await expect(cards).toHaveCount(4)

    await page.getByRole('button', { name: 'Authors', exact: true }).click()
    await page.getByRole('button', { name: 'Everyone but me' }).click()
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText('Not in any project')
    await expect(page.getByRole('button', { name: 'not by alice ×' })).toBeVisible()
    expect(
        await page.evaluate(
            () => JSON.parse(localStorage.getItem('github-radar:filters') ?? '{}') as unknown
        )
    ).toMatchObject({ authors: ['alice'], authorsExcluded: true })

    await page.getByRole('button', { name: 'All authors' }).click()
    await expect(cards).toHaveCount(4)
    expect(errors).toEqual([])
})

test('the Workflow board works anonymous, read-only', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const someone = { login: 'bob', avatar_url: 'https://example.invalid/b.png', html_url: '' }
    const pr = (id: number, title: string) => ({
        ...issue(id, title),
        html_url: `https://github.com/acme/widgets/pull/${id}`,
        pull_request: {}
    })
    const issues = [
        issue(1, 'Crash on startup'),
        issue(2, 'Add dark mode'),
        issue(3, 'Document the plugin API'),
        { ...issue(4, 'Speed up the search'), assignees: [someone] }
    ]
    const prs = [pr(5, 'Bump dependencies'), pr(6, 'Faster startup')]
    await page.route('https://api.github.com/**', (route: Route) => {
        const url = new URL(route.request().url())
        const q = url.searchParams.get('q') ?? ''
        const items = q.includes('is:pull-request') ? prs : issues
        return url.pathname === '/search/issues'
            ? route.fulfill({
                  status: 200,
                  contentType: 'application/json',
                  headers: { 'access-control-allow-origin': '*' },
                  body: JSON.stringify({ total_count: items.length, items })
              })
            : route.fulfill({ status: 404, body: '{}' })
    })
    await page.setViewportSize({ width: 1600, height: 900 })

    await page.goto('/?sources=org:acme')
    await expect(page.locator('article')).toHaveCount(6)
    await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Board' }).click()
    const board = page.getByRole('region', { name: 'Board' })
    // Empty columns are hidden; #1 has a label, #4 an assignee, PRs wait for review.
    await expect(board.getByRole('group')).toHaveCount(4)
    for (const name of [
        'Needs triage, 2 items',
        'To do, 1 item',
        'In progress, 1 item',
        'In review, 2 items'
    ])
        await expect(board.getByRole('group', { name })).toBeVisible()
    await expect(board.locator('[data-column]')).toHaveText([
        /^Needs triage/,
        /^To do/,
        /^In progress/,
        /^In review/
    ])
    await expect(board.locator('article')).toHaveCount(6)
    await expect(board.locator('[draggable="true"]')).toHaveCount(0)
    await expect(board).toContainText('dragging cards needs a project board')
    await expect(page.getByText('needs GitHub Projects')).toHaveCount(0)
    await expect(board.getByRole('link', { name: 'Open on GitHub' })).toHaveCount(0)

    // BOARD_SHOT=1 saves a screenshot for a visual check (BOARD_SHOT_PATH, else test-results).
    if (process.env['BOARD_SHOT'] === '1')
        await page.screenshot({
            path: process.env['BOARD_SHOT_PATH'] ?? 'test-results/board-workflow.png',
            fullPage: true
        })

    // A card opens the item panel as in the list.
    // Clicked near its edge: the title in the middle is a link to GitHub.
    await board
        .locator('article', { hasText: 'Faster startup' })
        .click({ position: { x: 8, y: 8 } })
    await expect(page.getByRole('complementary', { name: 'acme/widgets #6' })).toBeVisible()

    expect(errors).toEqual([])
})
