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
    <section className="mt-8 lg:mt-12 enter-rise enter-delay-3">
      <div className="pb-4">
        <h2 className="section-title">Activity</h2>
        <p className="mt-1 text-sm text-text-secondary">Events you attended, organized or volunteered at.</p>
      </div>
      <div>
        {loadingActivities ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : activities.length === 0 ? (
          <EmptyState
            icon="timeline"
            title="No attended events yet"
            description="Events you go to show up here."
            actionLabel="Browse events"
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
                  className="h-11 px-3 text-xs font-semibold sm:h-8"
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
                <ul className="bento-card divide-y divide-border-subtle p-0">
                  {visibleActivities.map((activity, index) => {
                    const startDate = new Date(activity.start_time);
                    const dateText = startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                    const timeText = [startDate, new Date(activity.end_time)]
                      .map((date) => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))
                      .join(' - ');
                    return (
                      <li key={`${activity.event_name}-${index}`} className="p-4 text-xs text-text-secondary">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="min-w-0 wrap-anywhere text-sm text-text-primary">{activity.event_name}</h3>
                          <RoleBadge role={activity.role} />
                        </div>
                        <p className="mt-1 font-semibold">{activity.club_name}</p>
                        <p>{dateText} · {timeText}</p>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
};

export default StudentDashboardActivityTracker;
