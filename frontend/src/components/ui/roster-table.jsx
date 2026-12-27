import React from 'react';
import { getPersonInitial } from '../../lib/utils';

// Shared Student/Email/Year/Department/Register No roster: mobile card list +
// desktop table. `extraColumns` appends up to a couple of action/status
// columns (Admin Access, Remove, Add) on desktop; `mobileTopRight`/
// `mobileFooter` render the same affordances on the mobile card layout
// without forking the whole table per caller. `renderBadge` shows a status
// under the student's name in both layouts.
export function RosterTable({
  rows,
  calculateYear,
  emptyMessage = 'No results found.',
  extraColumns = [],
  mobileTopRight,
  mobileFooter,
  renderBadge,
}) {
  if (rows.length === 0) {
    return <div className="px-4 py-10 text-sm text-text-secondary dark:text-text-dark-secondary">{emptyMessage}</div>;
  }

  // Stacked rows until the box (not the window) is wide enough for every column.
  return (
    <div className="@container">
      <ul className="divide-y divide-border-subtle @4xl:hidden dark:divide-border-strong">
        {rows.map((row) => {
          const initial = getPersonInitial(row);
          const year = calculateYear ? calculateYear(row.batch, row.degree, row.register_number) : (row.year || '-');
          return (
            <li key={row.id} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  {row.picture ? (
                    <img src={row.picture} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{initial}</div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold wrap-break-word">{row.name || 'Unnamed student'}</p>
                    <p className="text-xs break-all text-text-secondary dark:text-text-dark-secondary">{row.register_number || '-'}</p>
                    <p className="truncate text-xs text-text-secondary dark:text-text-dark-secondary" title={row.email || '-'}>{row.email || '-'}</p>
                    <p className="text-xs text-text-secondary dark:text-text-dark-secondary">{year} · {row.department || '-'}</p>
                    {renderBadge?.(row)}
                  </div>
                </div>
                {mobileTopRight ? mobileTopRight(row) : null}
              </div>
              {mobileFooter ? mobileFooter(row) : null}
            </li>
          );
        })}
      </ul>

      <div className="hidden @4xl:block">
        <table className="w-full min-w-176 table-fixed">
          <colgroup>
            <col className="w-[20%]" />
            <col />
            <col className="w-[8%]" />
            <col className="w-[14%]" />
            {/* Wide enough that a register number is never cut. */}
            <col className="w-36" />
            {extraColumns.map((column) => <col key={column.label} className="w-[12%]" />)}
          </colgroup>
          <thead className="bg-surface-muted dark:bg-border-strong/55">
            <tr className="border-b border-border-subtle dark:border-border-strong">
              {['Student', 'Email', 'Year', 'Department', 'Register No', ...extraColumns.map((column) => column.label)].map((header) => (
                <th
                  key={header}
                  className={`px-4 py-3 type-label text-text-secondary dark:text-text-dark-secondary ${extraColumns.some((column) => column.label === header) ? 'text-center' : 'text-left'}`}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const initial = getPersonInitial(row);
              return (
                <tr key={row.id} className="border-b border-border-subtle transition-colors hover:bg-surface-muted dark:border-border-strong dark:hover:bg-border-strong/50">
                  <td className="px-4 py-3 align-middle">
                    <div className="flex items-center gap-3">
                      {row.picture ? (
                        <img src={row.picture} alt={row.name || 'Student'} className="h-10 w-10 rounded-full object-cover" referrerPolicy="no-referrer" />
                      ) : (
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{initial}</div>
                      )}
                      <div className="min-w-0">
                        <span className="block truncate text-sm font-bold" title={row.name || 'Unnamed student'}>{row.name || 'Unnamed student'}</span>
                        {renderBadge?.(row)}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 align-middle text-sm text-text-secondary dark:text-text-dark-secondary">
                    <span className="block truncate" title={row.email || '-'}>{row.email || '-'}</span>
                  </td>
                  <td className="px-4 py-3 align-middle text-sm text-text-secondary dark:text-text-dark-secondary">{calculateYear ? calculateYear(row.batch, row.degree, row.register_number) : (row.year || '-')}</td>
                  <td className="px-4 py-3 align-middle text-sm text-text-secondary dark:text-text-dark-secondary">{row.department || '-'}</td>
                  <td className="px-4 py-3 align-middle text-sm text-text-secondary dark:text-text-dark-secondary">
                    <span className="block break-all">{row.register_number || '-'}</span>
                  </td>
                  {extraColumns.map((column) => (
                    <td key={column.label} className="px-4 py-3 align-middle text-center">{column.render(row)}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
