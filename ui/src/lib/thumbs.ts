import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Bounded-concurrency lazy loader for grid thumbnails.
 *
 * Telegram-backed storage should not be flooded with dozens of simultaneous
 * image reads when someone scrolls quickly through a folder of photos. We wait
 * until a tile is near the viewport, gate new uncached thumbnails to a small
 * concurrency window, cancel queued work if a tile scrolls away before starting,
 * and remember loaded IDs so splitter drags and column hides never flicker.
 */

const MAX_CONCURRENT = 4

const loadedIds = new Set<string>()
const failedIds = new Set<string>()

let activeCount = 0
const waitQueue: Array<() => void> = []

function pumpQueue() {
  while (activeCount < MAX_CONCURRENT && waitQueue.length > 0) {
    const next = waitQueue.shift()
    if (!next) continue
    activeCount += 1
    next()
  }
}

function acquireSlot(onGrant: () => void): () => void {
  let state: 'queued' | 'active' | 'done' = 'queued'

  const start = () => {
    if (state !== 'queued') {
      activeCount = Math.max(0, activeCount - 1)
      pumpQueue()
      return
    }
    state = 'active'
    onGrant()
  }

  waitQueue.push(start)
  pumpQueue()

  return () => {
    if (state === 'done') return
    if (state === 'queued') {
      state = 'done'
      const idx = waitQueue.indexOf(start)
      if (idx >= 0) waitQueue.splice(idx, 1)
      return
    }
    state = 'done'
    activeCount = Math.max(0, activeCount - 1)
    pumpQueue()
  }
}

export function useThumbLoader(id: string, url: string | undefined, enabled: boolean) {
  const hostRef = useRef<HTMLDivElement>(null)
  const releaseRef = useRef<(() => void) | null>(null)

  const [inView, setInView] = useState(() => loadedIds.has(id))
  const [shouldLoad, setShouldLoad] = useState(() => Boolean(url && loadedIds.has(id)))
  const [loaded, setLoaded] = useState(() => loadedIds.has(id))
  const [failed, setFailed] = useState(() => !url || failedIds.has(id))

  useEffect(() => {
    const alreadyLoaded = Boolean(url && loadedIds.has(id))
    const alreadyFailed = !url || failedIds.has(id)
    setLoaded(alreadyLoaded)
    setShouldLoad(alreadyLoaded)
    setFailed(alreadyFailed)
    setInView(alreadyLoaded)
  }, [id, url])

  useEffect(() => {
    if (!enabled || !url || loaded || failed) return
    const node = hostRef.current
    if (!node) return

    if (typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true)
          observer.disconnect()
        }
      },
      { rootMargin: '240px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [enabled, url, loaded, failed])

  useEffect(() => {
    if (!enabled || !url || !inView || loaded || failed || shouldLoad) return
    const release = acquireSlot(() => {
      setShouldLoad(true)
    })
    releaseRef.current = release
    return () => {
      release()
      if (releaseRef.current === release) releaseRef.current = null
    }
  }, [enabled, url, inView, loaded, failed, shouldLoad])

  const finish = useCallback(() => {
    releaseRef.current?.()
    releaseRef.current = null
  }, [])

  const onLoad = useCallback(() => {
    loadedIds.add(id)
    failedIds.delete(id)
    setLoaded(true)
    setFailed(false)
    finish()
  }, [id, finish])

  const onError = useCallback(() => {
    failedIds.add(id)
    setFailed(true)
    finish()
  }, [id, finish])

  return { hostRef, shouldLoad, loaded, failed, onLoad, onError }
}
