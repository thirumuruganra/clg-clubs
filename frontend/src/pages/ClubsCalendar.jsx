import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth-context';

// The calendar is a tab of the club dashboard, which has the menu and knows which events are the club's own.
const ClubsCalendar = () => {
  const { user } = useAuth();
  const { search } = useLocation();

  if (!user.managed_club_id) {
    return <Navigate to={user.role === 'CLUB_ADMIN' ? '/club/setup' : '/student/dashboard'} replace />;
  }
  return <Navigate to={`/club/dashboard/${user.managed_club_id}${search}`} state={{ tab: 'events' }} replace />;
};

export default ClubsCalendar;
