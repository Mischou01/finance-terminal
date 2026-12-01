/** Rows of shimmer sized like the table that is coming, so the layout doesn't jump. */
export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="px-3 py-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 py-[7px]">
          <div className="skeleton h-3 w-[56px]" />
          <div className="skeleton h-3 flex-1" style={{ maxWidth: 200 }} />
          <div className="skeleton ml-auto h-3 w-[60px]" />
          <div className="skeleton h-3 w-[52px]" />
          <div className="skeleton h-3 w-[68px]" />
        </div>
      ))}
    </div>
  );
}

export function BlockSkeleton({ height = 120 }: { height?: number }) {
  return <div className="skeleton m-3" style={{ height }} />;
}
