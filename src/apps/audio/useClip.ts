import { useEffect, useRef, useState } from 'react'

/** Plays one clip at a time. `playing` is its URL. */
export const useClip = () => {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)

  useEffect(() => () => audio.current?.pause(), [])

  const toggle = (src: string) => {
    audio.current?.pause()
    if (src === playing) return
    const next = new Audio(src)
    audio.current = next
    setPlaying(src)
    const show = (now: string | null) => {
      if (audio.current === next) setPlaying(now)
    }
    // Browsers also pause at the end, and media keys can pause and play.
    next.onplay = () => show(src)
    next.onpause = next.onerror = () => show(null)
    next.play().catch(() => show(null))
  }

  return { playing, toggle }
}
