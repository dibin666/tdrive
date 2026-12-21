import clsx from 'clsx'
import { kindOf } from '../lib/format'

/**
 * BrandMark is the crisp four-color geometric prism mark inspired by Google Drive.
 */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={clsx('shrink-0', className)}
    >
      <path d="M9.6 4.5h8.8l7.2 12.5-4.4 6.5H6.8L2.4 17 9.6 4.5z" className="fill-[#e8f0fe] dark:fill-[#282a2c]" />
      <path d="M9.6 4.5h8.8l5.6 9.8h-8.8L9.6 4.5z" className="fill-[#4285f4] dark:fill-[#669df6]" />
      <path d="M2.4 17l7.2-12.5 4.4 7.6-7.2 11.4L2.4 17z" className="fill-[#34a853] dark:fill-[#5bb974]" />
      <path d="M6.8 23.5l4.4-6.5h14.4l-4.4 6.5H6.8z" className="fill-[#fbbc04] dark:fill-[#fcc934]" />
      <path d="M18.4 14.3h5.6l1.6 2.7-4.4 6.5h-4.4l1.6-9.2z" className="fill-[#ea4335] dark:fill-[#ee675c]" />
    </svg>
  )
}

export function Logo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <BrandMark size={size === 'lg' ? 36 : 26} />
      <span
        className={clsx(
          'font-normal tracking-tight text-[var(--muted)]',
          size === 'lg' ? 'text-2xl' : 'text-[19px]',
        )}
      >
        TDrive
      </span>
    </div>
  )
}

/**
 * Google Drive semantic file-type icons.
 * Folders use neutral slate (switching to Google Blue when active);
 * files use compact, unmistakable Google semantic colored tiles so large
 * directories can be scanned in a glance.
 */
export function EntryIcon({
  name,
  mime,
  isDir,
  size = 19,
  active = false,
}: {
  name: string
  mime?: string
  isDir: boolean
  size?: number
  active?: boolean
}) {
  if (isDir) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className={clsx(
          'shrink-0 transition-colors',
          active ? 'text-[var(--primary)]' : 'text-[#5f6368] dark:text-[#c4c7c5]',
        )}
      >
        <path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z" />
      </svg>
    )
  }

  const kind = kindOf(name, mime)

  switch (kind) {
    case 'image':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3.5" className="fill-[#d93025] dark:fill-[#ee675c]" />
          <circle cx="8.5" cy="9" r="1.7" className="fill-white dark:fill-[#131314]" />
          <path d="m5 17 4.2-4.5 3.1 3.2 2.4-2.4L19 17H5z" className="fill-white dark:fill-[#131314]" />
        </svg>
      )
    case 'video':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3.5" className="fill-[#ea4335] dark:fill-[#ee675c]" />
          <path d="m10 9 5.5 3-5.5 3V9z" className="fill-white dark:fill-[#131314]" />
        </svg>
      )
    case 'pdf':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="2.5" width="18" height="19" rx="3.5" className="fill-[#d93025] dark:fill-[#f28b82]" />
          <text
            x="12"
            y="14.7"
            textAnchor="middle"
            fontSize="7"
            fontWeight="700"
            fontFamily="sans-serif"
            className="fill-white dark:fill-[#131314]"
          >
            PDF
          </text>
        </svg>
      )
    case 'sheet':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="2.5" width="18" height="19" rx="3.5" className="fill-[#188038] dark:fill-[#81c995]" />
          <path
            d="M7 9h10M7 13h10M7 17h10M11.5 9v8"
            strokeWidth="1.5"
            className="stroke-white dark:stroke-[#131314]"
          />
        </svg>
      )
    case 'doc':
    case 'markdown':
    case 'text':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="2.5" width="18" height="19" rx="3.5" className="fill-[#1a73e8] dark:fill-[#8ab4f8]" />
          <path
            d="M7 9h10M7 13h10M7 17h6"
            strokeWidth="1.65"
            strokeLinecap="round"
            className="stroke-white dark:stroke-[#131314]"
          />
        </svg>
      )
    case 'code':
    case 'subtitle':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="2.5" width="18" height="19" rx="3.5" className="fill-[#1a73e8] dark:fill-[#8ab4f8]" />
          <path
            d="m9.5 9-3 3 3 3M14.5 9l3 3-3 3"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-white dark:stroke-[#131314]"
          />
        </svg>
      )
    case 'audio':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3.5" className="fill-[#f9ab00] dark:fill-[#fdd663]" />
          <path
            d="M11 16.5a2 2 0 1 1-2-2 2 2 0 0 1 2 2zm0 0V8.5l6-1.5v7.5a2 2 0 1 1-2-2"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-white dark:stroke-[#131314]"
          />
        </svg>
      )
    case 'slides':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="2.5" width="18" height="19" rx="3.5" className="fill-[#f9ab00] dark:fill-[#fdd663]" />
          <rect x="7" y="8" width="10" height="7" rx="1" strokeWidth="1.6" className="stroke-white dark:stroke-[#131314]" />
        </svg>
      )
    case 'archive':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3.5" className="fill-[#5f6368] dark:fill-[#9aa0a6]" />
          <path
            d="M12 6v2M12 10v2M12 14v3M10 17h4"
            strokeWidth="1.7"
            strokeLinecap="round"
            className="stroke-white dark:stroke-[#131314]"
          />
        </svg>
      )
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <path
            d="M6 2.5h8l5 5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4A1.5 1.5 0 0 1 6.5 2.5z"
            className="fill-[#747775] dark:fill-[#9aa0a6]"
          />
          <path d="M14 2.5v5h5" className="fill-[#bdc1c6] dark:fill-[#5f6368]" />
        </svg>
      )
  }
}
