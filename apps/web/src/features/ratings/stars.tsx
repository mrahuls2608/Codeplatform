/** "★★★" with the number spelled out for screen readers (RANK-3). */
export function Stars({ count }: { count: number }) {
  return (
    <span className="text-warning" title={`${count} star${count === 1 ? '' : 's'}`}>
      <span aria-hidden="true">{'★'.repeat(count)}</span>
      <span className="sr-only">
        {count} star{count === 1 ? '' : 's'}
      </span>
    </span>
  );
}
