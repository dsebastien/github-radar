import clsx from 'clsx'
import { memo, useCallback, useState, type ReactNode } from 'react'
import type { BoardColumn, BoardProject, BoardState } from '@/lib/board'
import type { Item, Project } from '@/lib/types'
import { pluralize } from '@/lib/utils'
import { Button, ExternalIcon, Spinner } from './ui'

interface Props {
    state: BoardState
    projects: BoardProject[]
    /** The project shown, null unless the state is ready. */
    chosen: BoardProject | null
    /** The chosen project's details once the viewer's projects are loaded. */
    project: Project | null
    columns: BoardColumn[]
    /** Cards can be dragged: the project's Status options are known. */
    canMove: boolean
    onChoose: (projectId: string) => void
    onMove: (item: Item, to: BoardColumn) => void
    onLogin: (() => void) | null
    renderCard: (item: Item) => ReactNode
}

/** The board layout: one project's items in Status columns, moved by drag and drop. */
export function Board({
    state,
    projects,
    chosen,
    project,
    columns,
    canMove,
    onChoose,
    onMove,
    onLogin,
    renderCard
}: Props) {
    // The card being dragged and the column it comes from; the column under it.
    const [dragging, setDragging] = useState<{ id: number; from: string } | null>(null)
    const [over, setOver] = useState<string | null>(null)
    const startDrag = useCallback((id: number, from: string) => setDragging({ id, from }), [])
    const endDrag = useCallback(() => {
        setDragging(null)
        setOver(null)
    }, [])

    if (state === 'needs-projects')
        return (
            <Notice title='The board needs GitHub Projects.'>
                The board shows the Status of a GitHub Project. Log in with a token that has the
                Projects permission (read and write) to see your items in its columns.
                {onLogin && (
                    <div>
                        <Button variant='primary' size='sm' className='mt-4' onClick={onLogin}>
                            Log in with a token
                        </Button>
                    </div>
                )}
            </Notice>
        )
    if (state === 'loading')
        return (
            <div className='bg-surface border-line text-muted flex items-center justify-center gap-2 rounded-xl border p-10 text-sm'>
                <Spinner />
                Loading project memberships…
            </div>
        )
    if (state === 'empty' || !chosen)
        return (
            <Notice title='No item shown is in a project.'>
                The board lays out the items of one GitHub Project by Status. Add items to a project
                from the item panel, or loosen the filters.
            </Notice>
        )

    const accepts = (c: BoardColumn) => dragging !== null && c.droppable && dragging.from !== c.key

    return (
        <section className='space-y-3' aria-label='Board'>
            <div className='flex flex-wrap items-center gap-2 text-sm'>
                <label className='text-muted text-xs font-semibold' htmlFor='board-project'>
                    Project
                </label>
                <select
                    id='board-project'
                    value={chosen.id}
                    onChange={(e) => onChoose(e.target.value)}
                    className='bg-well border-line rounded-lg border px-2 py-1.5 text-sm'
                >
                    {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                            ▦ {p.title} ({p.count})
                        </option>
                    ))}
                </select>
                {project && (
                    <a
                        href={project.url}
                        target='_blank'
                        rel='noreferrer'
                        className='text-secondary-text inline-flex items-center gap-1 text-xs font-semibold hover:underline'
                    >
                        Open on GitHub <ExternalIcon />
                    </a>
                )}
                {!canMove && (
                    <span className='text-faint text-xs'>
                        {project
                            ? 'This project has no Status field: cards cannot move.'
                            : 'Loading the Status options…'}
                    </span>
                )}
            </div>
            <div className='flex gap-3 overflow-x-auto pb-2'>
                {columns.map((c) => (
                    <div
                        key={c.key}
                        role='group'
                        aria-label={`${c.name}, ${pluralize(c.items.length, 'item')}`}
                        data-column={c.name}
                        className={clsx(
                            'bg-well/60 border-line flex max-h-[75vh] w-80 shrink-0 flex-col rounded-xl border transition',
                            over === c.key &&
                                accepts(c) &&
                                'border-secondary-text bg-secondary/10 ring-secondary-text/40 ring-2'
                        )}
                        onDragOver={(e) => {
                            if (!accepts(c)) return
                            e.preventDefault()
                            e.dataTransfer.dropEffect = 'move'
                            if (over !== c.key) setOver(c.key)
                        }}
                        onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                                setOver((k) => (k === c.key ? null : k))
                        }}
                        onDrop={(e) => {
                            e.preventDefault()
                            const from = dragging && columns.find((x) => x.key === dragging.from)
                            const item = from?.items.find((i) => i.id === dragging?.id)
                            endDrag()
                            if (item && accepts(c)) onMove(item, c)
                        }}
                    >
                        <h2 className='flex items-center gap-2 px-3 pt-3 pb-2 text-sm font-extrabold'>
                            <span className={clsx('truncate', c.optionId === null && 'italic')}>
                                {c.name}
                            </span>
                            <span className='text-faint font-mono text-xs'>{c.items.length}</span>
                        </h2>
                        <ColumnBody
                            columnKey={c.key}
                            items={c.items}
                            canMove={canMove}
                            draggingId={dragging?.from === c.key ? dragging.id : null}
                            onDragStart={startDrag}
                            onDragEnd={endDrag}
                            renderCard={renderCard}
                        />
                    </div>
                ))}
            </div>
        </section>
    )
}

/**
 * The cards of a column. Memoized: dragging over the board re-renders the column frames
 * (highlight), not every card.
 */
const ColumnBody = memo(function ColumnBody({
    columnKey,
    items,
    canMove,
    draggingId,
    onDragStart,
    onDragEnd,
    renderCard
}: {
    columnKey: string
    items: Item[]
    canMove: boolean
    /** The card of this column being dragged, if any. */
    draggingId: number | null
    onDragStart: (id: number, from: string) => void
    onDragEnd: () => void
    renderCard: (item: Item) => ReactNode
}) {
    return (
        <div className='flex min-h-16 flex-col gap-2 overflow-y-auto px-2 pb-2'>
            {items.map((item) => (
                <div
                    key={item.id}
                    draggable={canMove}
                    onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('text/plain', String(item.id))
                        onDragStart(item.id, columnKey)
                    }}
                    onDragEnd={onDragEnd}
                    className={clsx(
                        canMove && 'cursor-grab',
                        draggingId === item.id && 'opacity-50'
                    )}
                >
                    {renderCard(item)}
                </div>
            ))}
        </div>
    )
})

function Notice({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className='bg-surface border-line rounded-xl border p-10 text-center'>
            <p className='text-lg font-bold'>{title}</p>
            <div className='text-muted mx-auto mt-1 max-w-md text-sm'>{children}</div>
        </div>
    )
}
