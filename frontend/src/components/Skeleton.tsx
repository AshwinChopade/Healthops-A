import React from 'react'

// A single shimmering block — the basic building unit
export function SkeletonBox({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} />
}

// Mimics one stat card: small label + big number
export function SkeletonStatCard() {
  return (
    <div className="rounded-2xl p-5 bg-gray-100 dark:bg-gray-800">
      <SkeletonBox className="h-3 w-20 mb-3" />
      <SkeletonBox className="h-8 w-14" />
    </div>
  )
}

// A grid of stat cards — pass however many you need
export function SkeletonStatGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonStatCard key={i} />
      ))}
    </div>
  )
}

// Mimics one row in a list — avatar circle + two lines of text
export function SkeletonRow() {
  return (
    <div className="px-5 py-3 flex items-center gap-3 border-b border-gray-50 dark:border-gray-700 last:border-0">
      <SkeletonBox className="w-8 h-8 rounded-full flex-shrink-0" />
      <div className="flex-1">
        <SkeletonBox className="h-3 w-1/2 mb-2" />
        <SkeletonBox className="h-2.5 w-1/3" />
      </div>
    </div>
  )
}

// A panel containing a header + several skeleton rows — mimics "Recent Patients" type panels
export function SkeletonPanel({ rows = 5 }: { rows?: number }) {
  return (
    <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700">
        <SkeletonBox className="h-4 w-32" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  )
}

// The full dashboard skeleton — stat grid + two side-by-side panels
export function DashboardSkeleton({ statCount = 4 }: { statCount?: number }) {
  return (
    <div className="space-y-5">
      <SkeletonStatGrid count={statCount} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <SkeletonPanel rows={5} />
        <SkeletonPanel rows={5} />
      </div>
    </div>
  )
}