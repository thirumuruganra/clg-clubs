import React, { useState } from 'react';
import { Button } from '../ui/button';
import { EmptyState } from '../ui/empty-state';
import { Skeleton } from '../ui/skeleton';
import { StatusBadge } from '../ui/status-badge';

const ROLES = {
  PARTICIPANT: { label: 'Attended', tone: 'neutral' },
  CLUB_MEMBER: { label: 'Organized', tone: 'info' },
  VOLUNTEER: { label: 'Volunteered', tone: 'success' },
};

const RoleBadge = ({ role }) => <StatusBadge tone={ROLES[role].tone}>{ROLES[role].label}</StatusBadge>;

const StudentDashboardActivityTracker = ({ loadingActivities, activities, onBrowseEvents }) => {
  const [roleFilter, setRoleFilter] = useState('all');
  const byRole = (role) => (role === 'all' ? activities : activities.filter((activity) => activity.role === role));
  const visibleActivities = byRole(roleFilter);

  return (
    <section className="mb-8 mt-10 enter-rise enter-delay-3">
      <div className="px-4 pb-4">
        <h2 className="section-title text-subheading">Student Activity Tracker</h2>
        <p className="mt-1 text-sm text-text-secondary dark:text-text-dark-secondary">Events you attended, organized or volunteered at.</p>
      </div>
      <div className="px-4">
        {loadingActivities ? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : activities.length === 0 ? (
          <EmptyState
            icon="timeline"
            title="No attended events yet"
            description="Participate in events to build activity history and points."
            actionLabel="Browse Events"
            onAction={onBrowseEvents}
          />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {['all', ...Object.keys(ROLES)].map((role) => (
                <Button
                  key={role}
                  onClick={() => setRoleFilter(role)}
                  variant={roleFilter === role ? 'primary' : 'secondary'}
                  size="sm"
                  className="h-8 rounded-full border border-transparent px-3 text-xs font-semibold tracking-[0.08em]"
                  aria-pressed={roleFilter === role}
                >
                  {ROLES[role]?.label || 'All'} ({byRole(role).length})
                </Button>
              ))}
            </div>

            {visibleActivities.length === 0 ? (
              <p className="py-6 text-sm text-text-secondary dark:text-text-dark-secondary">No events with this role yet.</p>
            ) : (
              <>
                <div className="space-y-3 md:hidden">
                  {visibleActivities.map((activity, index) => {
                    const startDate = new Date(activity.start_time);
                    const endDate = new Date(activity.end_time);
                    const dateText = startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                    const timeText = `${startDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} - ${endDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
                    return (
                      <article key={`${activity.event_name}-${index}`} className="rounded-xl border border-border-subtle bg-surface-panel p-4 shadow-soft-sm dark:border-border-strong dark:bg-surface-elevated">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="min-w-0 wrap-break-word text-sm font-bold text-text-primary dark:text-white">{activity.event_name}</h3>
                          <RoleBadge role={activity.role} />
                        </div>
                        <p className="mt-1 text-xs text-text-secondary dark:text-text-dark-secondary">{activity.club_name}</p>
                        <p className="mt-2 text-xs text-text-secondary dark:text-text-dark-secondary">{dateText}</p>
                        <p className="text-xs text-text-secondary dark:text-text-dark-secondary">{timeText}</p>
                      </article>
                    );
                  })}
                </div>

                <div className="hidden overflow-x-auto rounded-xl border border-border-subtle bg-surface-panel shadow-soft-sm dark:border-border-strong dark:bg-surface-elevated md:block">
                  <table className="w-full min-w-160 text-left text-sm text-text-primary dark:text-white">
                    <thead className="bg-surface-muted text-xs uppercase text-text-secondary dark:bg-border-strong dark:text-text-dark-secondary">
                      <tr>
                        <th className="whitespace-nowrap px-3 py-3 md:px-6">Event Name</th>
                        <th className="whitespace-nowrap px-3 py-3 md:px-6">Club Name</th>
                        <th className="whitespace-nowrap px-3 py-3 md:px-6">Role</th>
                        <th className="whitespace-nowrap px-3 py-3 md:px-6">Date</th>
                        <th className="whitespace-nowrap px-3 py-3 md:px-6">Start Time</th>
                        <th className="whitespace-nowrap px-3 py-3 md:px-6">End Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle border-t border-border-subtle dark:divide-border-strong dark:border-border-strong">
                      {visibleActivities.map((activity, index) => {
                        const startDate = new Date(activity.start_time);
                        const endDate = new Date(activity.end_time);
                        const dateText = startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                        const startText = startDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
                        const endText = endDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
                        return (
                          <tr key={`${activity.event_name}-${index}`} className="transition-colors hover:bg-surface-muted dark:hover:bg-surface-panel">
                            <td className="px-3 py-4 font-medium md:px-6">{activity.event_name}</td>
                            <td className="px-3 py-4 md:px-6">{activity.club_name}</td>
                            <td className="px-3 py-4 md:px-6"><RoleBadge role={activity.role} /></td>
                            <td className="whitespace-nowrap px-3 py-4 md:px-6">{dateText}</td>
                            <td className="px-3 py-4 md:px-6">{startText}</td>
                            <td className="px-3 py-4 md:px-6">{endText}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
};

export default StudentDashboardActivityTracker;
