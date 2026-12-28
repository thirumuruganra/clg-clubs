import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth-context';
import { getClubIconUrl, getClubInitial, getErrorMessage, getPersonInitial } from '../lib/utils';
import wavcIcon from '../assets/WAVC-edit.png';
import { Button } from '../components/ui/button';
import { FieldMessage } from '../components/ui/field-message';
import { ActionToast } from '../components/ui/action-toast';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { SearchBar } from '../components/ui/search-bar';
import { Select } from '../components/ui/select';
import StudentDashboardActivityTracker from '../components/student-dashboard/StudentDashboardActivityTracker';
import { getEffectiveAcademicYear } from '../lib/academicYear';
import { fetchJson, getCached, setCached } from '../lib/pageCache';

const PREDEFINED_INTERESTS = [
  'AI',
  'Machine Learning',
  'Robotics',
  'Web Development',
  'App Development',
  'Cybersecurity',
  'Cloud',
  'Entrepreneurship',
  'Design',
  'Photography',
  'Music',
  'Dance',
  'Sports',
  'Film',
  'Public Speaking',
];

const COURSE_OPTIONS = [
  'Biomedical Engineering',
  'Chemical Engineering',
  'Civil Engineering',
  'Artificial Intelligence and Data Science',
  'Computer Science and Engineering',
  'Computer Science and Engineering (Internet of Things)',
  'Computer Science and Engineering (Cyber Security)',
  'Electrical and Electronics Engineering',
  'ECE',
  'ECE (VLSI Design and Technology)',
  'IT',
  'Mechanical Engineering',
];

const DEGREE_OPTIONS = [
  'B.E.',
  'B.Tech',
  'M.E.',
  'M.Tech Integrated',
  'M.Tech',
];

const ACTIVITY_URL = '/api/rsvp/rsvps/me/activity';
const FIELD_ORDER = ['register_number', 'batch', 'department', 'degree', 'section', 'interests'];
const SECTION_OPTIONS = ['A', 'B', 'C'];
const DEGREES_WITHOUT_SECTIONS = ['M.Tech Integrated'];

const REGISTER_NUMBER_PATTERN = /^3122\d{9}$/;
const PASSOUT_YEAR_PATTERN = /^\d{4}$/;
const PASSOUT_YEAR_MAX_AHEAD = 6;
const EMPTY_FIELD_ERRORS = {
  register_number: '',
  batch: '',
  department: '',
  degree: '',
  section: '',
  interests: '',
};

function getStudentProfileErrors(formData, minPassoutYear, maxPassoutYear, savedPassoutYear) {
  const errors = { ...EMPTY_FIELD_ERRORS };
  const registerNumber = String(formData.register_number || '').trim();
  const passoutYear = String(formData.batch || '').trim();
  const department = String(formData.department || '').trim();
  const degree = String(formData.degree || '').trim();

  if (!registerNumber) {
    errors.register_number = 'Register number is required.';
  } else if (!REGISTER_NUMBER_PATTERN.test(registerNumber)) {
    errors.register_number = 'Register number must be exactly 13 digits and start with 3122.';
  }

  if (!passoutYear) {
    errors.batch = 'Passout year is required.';
  } else if (!PASSOUT_YEAR_PATTERN.test(passoutYear)) {
    errors.batch = 'Passout year must be a 4-digit year (e.g. 2027).';
  } else if (passoutYear !== savedPassoutYear) {
    const passoutYearValue = Number(passoutYear);
    if (passoutYearValue < minPassoutYear || passoutYearValue > maxPassoutYear) {
      errors.batch = `Passout year must be between ${minPassoutYear} and ${maxPassoutYear}.`;
    }
  }

  if (!department) {
    errors.department = 'Course is required.';
  }

  if (!degree) {
    errors.degree = 'Degree is required.';
  }

  const section = String(formData.section || '').trim();
  if (!section && !DEGREES_WITHOUT_SECTIONS.includes(degree)) {
    errors.section = 'Section is required.';
  }

  if ((formData.interests || []).length < 3) {
    errors.interests = 'Select at least 3 interests.';
  }

  return errors;
}

function hasStudentProfileErrors(errors) {
  return Object.values(errors).some(Boolean);
}

const StudentProfile = () => {
  const { user, loading, logout, refetchUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = location.state?.from;

  const [formData, setFormData] = useState({ register_number: '', batch: '', department: '', degree: '', section: '', interests: [] });
  const [clubs, setClubs] = useState([]);
  const [saving, setSaving] = useState(false);
  const [pictureError, setPictureError] = useState(false);
  const [clubSearch, setClubSearch] = useState('');
  const [clubSearchOpen, setClubSearchOpen] = useState(false);
  const [followError, setFollowError] = useState('');
  const [interestInput, setInterestInput] = useState('');
  const [fieldErrors, setFieldErrors] = useState(EMPTY_FIELD_ERRORS);
  const [saveError, setSaveError] = useState('');
  const [activities, setActivities] = useState(() => getCached(ACTIVITY_URL)); // undefined while loading
  const fieldRefs = useRef({});
  const academicYear = getEffectiveAcademicYear();
  const minPassoutYear = academicYear;
  const maxPassoutYear = academicYear + PASSOUT_YEAR_MAX_AHEAD;

  const isIncomplete = user?.profile_complete === false;

  // Check if the user has a valid picture URL
  const hasValidPicture = user?.picture && user.picture.trim() !== '' && !pictureError;

  useEffect(() => {
    if (!loading && !user) { navigate('/login'); return; }
    if (user) {
      setFormData({
        register_number: user.register_number || '',
        batch: user.batch || '',
        department: user.department || '',
        degree: user.degree || '',
        section: user.section || '',
        interests: user.interests || []
      });
      setFieldErrors(EMPTY_FIELD_ERRORS);
      setSaveError('');
      fetch('/api/clubs/').then(r => r.json()).then(setClubs).catch(() => {});
    }
  }, [user, loading, navigate]);

  // Not during first setup: a new student has no history yet.
  const showActivity = Boolean(user) && !isIncomplete;

  useEffect(() => {
    if (!showActivity) return;
    fetchJson(ACTIVITY_URL)
      .then((data) => {
        if (data) setCached(ACTIVITY_URL, data);
        setActivities((previous) => data || previous || []);
      })
      .catch(() => setActivities((previous) => previous || []));
  }, [showActivity]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setSaveError('');
    setFieldErrors((prev) => ({ ...prev, [name]: '' }));

    if (name === 'register_number') {
      const digitsOnly = String(value || '').replace(/\D/g, '').slice(0, 13);
      setFormData((prev) => ({ ...prev, register_number: digitsOnly }));
      return;
    }

    if (name === 'batch') {
      const digitsOnly = String(value || '').replace(/\D/g, '').slice(0, 4);
      setFormData((prev) => ({ ...prev, batch: digitsOnly }));
      return;
    }

    if (name === 'degree' && DEGREES_WITHOUT_SECTIONS.includes(value)) {
      setFieldErrors((prev) => ({ ...prev, section: '' }));
      setFormData((prev) => ({ ...prev, degree: value, section: '' }));
      return;
    }

    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleFieldBlur = (e) => {
    const { name } = e.target;
    if (!name || !(name in EMPTY_FIELD_ERRORS)) return;

    const nextErrors = getStudentProfileErrors(formData, minPassoutYear, maxPassoutYear, user.batch);
    setFieldErrors((prev) => ({ ...prev, [name]: nextErrors[name] }));
  };

  const syncInterestErrors = (nextInterests) => {
    const nextErrors = getStudentProfileErrors(
      { ...formData, interests: nextInterests },
      minPassoutYear,
      maxPassoutYear,
      user.batch,
    );
    setFieldErrors((prev) => ({ ...prev, interests: nextErrors.interests }));
  };

  const setClubFollowState = (clubId, isFollowing) => {
    setClubs((prev) => prev.map((club) => (
      club.id === clubId
        ? { ...club, is_following: isFollowing, follower_count: club.follower_count + (isFollowing ? 1 : -1) }
        : club
    )));
  };

  const handleFollowClub = async (clubId) => {
    setFollowError('');
    setClubSearch('');
    setClubSearchOpen(false);
    try {
      const res = await fetch(`/api/follow/clubs/${clubId}/follow`, { method: 'POST' });
      if (res.ok) {
        setClubFollowState(clubId, true);
      } else {
        const data = await res.json().catch(() => null);
        setFollowError(data?.detail || 'Could not follow this club right now.');
      }
    } catch {
      setFollowError('Unable to follow this club right now.');
    }
  };

  const handleUnfollowClub = async (clubId) => {
    setFollowError('');
    try {
      const res = await fetch(`/api/follow/clubs/${clubId}/follow`, { method: 'DELETE' });
      if (res.ok) {
        setClubFollowState(clubId, false);
      } else {
        const data = await res.json().catch(() => null);
        setFollowError(data?.detail || 'Could not unfollow this club right now.');
      }
    } catch {
      setFollowError('Unable to unfollow this club right now.');
    }
  };

  const addInterest = (rawInterest) => {
    const normalized = String(rawInterest || '').trim();
    if (!normalized) return;

    const exists = formData.interests.some(
      (interest) => String(interest).toLowerCase() === normalized.toLowerCase()
    );
    if (exists || formData.interests.length >= 50) return;

    const nextInterests = [...formData.interests, normalized];
    setSaveError('');
    setFormData((prev) => ({
      ...prev,
      interests: nextInterests,
    }));
    syncInterestErrors(nextInterests);
  };

  const handleAddCustomInterest = () => {
    addInterest(interestInput);
    setInterestInput('');
  };

  const handleRemoveInterest = (interestToRemove) => {
    const nextInterests = formData.interests.filter(
      (interest) => String(interest).toLowerCase() !== String(interestToRemove).toLowerCase()
    );
    setSaveError('');
    setFormData((prev) => ({
      ...prev,
      interests: nextInterests,
    }));
    syncInterestErrors(nextInterests);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaveError('');

    const nextErrors = getStudentProfileErrors(formData, minPassoutYear, maxPassoutYear, user.batch);
    setFieldErrors(nextErrors);
    if (hasStudentProfileErrors(nextErrors)) {
      setSaveError('Fix the highlighted fields and try again.');
      const firstErrorField = FIELD_ORDER.find((field) => nextErrors[field]);
      const target = fieldRefs.current[firstErrorField];
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.focus({ preventScroll: true });
      }
      return;
    }

    const registerNumber = String(formData.register_number || '').trim();
    const passoutYear = String(formData.batch || '').trim();

    setSaving(true);
    try {
      const res = await fetch(`/api/users/${user.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          register_number: registerNumber,
          batch: passoutYear,
        })
      });
      if (res.ok) {
        await refetchUser();
        navigate(returnTo || '/student/dashboard');
      } else {
        const errorPayload = await res.json().catch(() => null);
        setSaveError(getErrorMessage(errorPayload, 'Failed to save profile.'));
      }
    } catch {
      setSaveError('An error occurred while saving your profile.');
    }
    finally { setSaving(false); }
  };

  if (loading) return (
    <div className="ambient-light min-h-dvh flex items-center justify-center text-text-secondary">
      <div className="animate-pulse">Loading profile...</div>
    </div>
  );

  if (!user) return null;

  // Available clubs = all clubs the student isn't already following
  const followedClubs = clubs.filter(c => c.is_following);
  const availableClubs = clubs.filter(c => !c.is_following);
  const normalizedClubSearch = clubSearch.trim().toLowerCase();
  const matchedClubs = availableClubs
    .filter((club) => {
      if (!normalizedClubSearch) return true;
      return String(club.name || '').toLowerCase().includes(normalizedClubSearch);
    })
    .slice(0, 8);

  return (
    <div className="ambient-light min-h-dvh font-body text-slate-900 dark:text-white">
      <header className="flex h-20 items-center justify-between px-4 sm:px-6 lg:px-8 border-b border-border-subtle dark:border-border-strong">
        <div className="flex items-center gap-3">
          <div className="size-8"><img src={wavcIcon} alt="WAVC" className="w-full h-full object-contain" /></div>
          <span className="text-xl font-bold">WAVC</span>
        </div>
        <div className="flex items-center gap-2">
          {/* An incomplete profile gets sent straight back here, losing the page to return to (a scanned QR). */}
          {!isIncomplete && (
            <button
              type="button"
              onClick={() => navigate('/student/dashboard')}
              className="h-12 px-3 sm:px-4 rounded-xl border border-border-subtle dark:border-border-strong text-xs sm:text-sm font-medium hover:bg-surface-muted dark:hover:bg-border-strong transition-colors"
            >
              Back to Dashboard
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="h-12 px-3 sm:px-4 rounded-xl border border-border-subtle dark:border-border-strong text-xs sm:text-sm font-medium hover:bg-surface-muted dark:hover:bg-border-strong transition-colors"
          >
            Sign Out
          </button>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <h1 className="type-page-title mb-2">{isIncomplete ? 'Set up your student profile' : 'Edit your student profile'}</h1>
        <p className="type-lead mb-8 text-text-secondary dark:text-text-dark-secondary">
          Keep your details up to date for better recommendations, easier registrations, and relevant club activity.
        </p>

        <form onSubmit={handleSave} noValidate className="space-y-8">
            <ActionToast message={saveError} tone="error" />

            <div className="border border-dashed border-border-subtle dark:border-border-strong rounded-xl p-4 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-6">
              <div className="w-24 h-24 rounded-full border-2 border-dashed border-text-secondary/30 flex items-center justify-center shrink-0 bg-surface-muted overflow-hidden">
                {hasValidPicture ? (
                  <img
                    src={user.picture}
                    alt={user.name}
                    className="w-full h-full rounded-full object-cover"
                    onError={() => setPictureError(true)}
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="text-4xl font-bold text-text-secondary">{getPersonInitial(user)}</span>
                )}
              </div>
              <div className="flex-1">
                <h2 className="text-xl font-semibold mb-1">Profile picture</h2>
                <p className="type-body text-text-secondary dark:text-text-dark-secondary">
                  Your Google profile picture is used automatically. It updates when your Google account photo changes.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
              <div className="space-y-1">
                <Label htmlFor="profile-name">Full Name</Label>
                <Input id="profile-name" type="text" value={user.name || ''} disabled className="opacity-70" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="profile-email">Email</Label>
                <Input id="profile-email" type="text" value={user.email || ''} disabled className="opacity-70" />
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label htmlFor="profile-register-number" required>Register Number</Label>
                <Input
                  ref={(el) => { fieldRefs.current.register_number = el; }}
                  id="profile-register-number"
                  type="text"
                  name="register_number"
                  value={formData.register_number}
                  onChange={handleChange}
                  onBlur={handleFieldBlur}
                  required
                  aria-required="true"
                  aria-invalid={fieldErrors.register_number ? 'true' : 'false'}
                  aria-describedby={fieldErrors.register_number ? 'profile-register-number-error' : undefined}
                  inputMode="numeric"
                  pattern="3122\d{9}"
                  maxLength={13}
                  placeholder="e.g. 3122012345678"
                  className={fieldErrors.register_number ? 'border-danger focus-visible:ring-danger' : undefined}
                />
                <FieldMessage id="profile-register-number-error" tone="error">{fieldErrors.register_number}</FieldMessage>
              </div>
              <div className="space-y-1">
                <Label htmlFor="profile-batch" required>Passout Year</Label>
                <Input
                  ref={(el) => { fieldRefs.current.batch = el; }}
                  id="profile-batch"
                  type="text"
                  name="batch"
                  value={formData.batch}
                  onChange={handleChange}
                  onBlur={handleFieldBlur}
                  required
                  aria-required="true"
                  aria-invalid={fieldErrors.batch ? 'true' : 'false'}
                  aria-describedby={fieldErrors.batch ? 'profile-batch-error' : undefined}
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  min={String(minPassoutYear)}
                  max={String(maxPassoutYear)}
                  placeholder="e.g. 2027"
                  className={fieldErrors.batch ? 'border-danger focus-visible:ring-danger' : undefined}
                />
                <FieldMessage id="profile-batch-error" tone="error">{fieldErrors.batch}</FieldMessage>
              </div>
              <div className="space-y-1">
                <Label htmlFor="profile-department" required>Course</Label>
                <Select
                  ref={(el) => { fieldRefs.current.department = el; }}
                  id="profile-department"
                  name="department"
                  value={formData.department}
                  onChange={handleChange}
                  onBlur={handleFieldBlur}
                  required
                  aria-required="true"
                  aria-invalid={fieldErrors.department ? 'true' : 'false'}
                  aria-describedby={fieldErrors.department ? 'profile-department-error' : undefined}
                  className={fieldErrors.department ? 'border-danger focus-visible:ring-danger' : undefined}
                >
                  <option value="" disabled>Select your course</option>
                  {COURSE_OPTIONS.map((course) => (
                    <option key={course} value={course}>{course}</option>
                  ))}
                </Select>
                <FieldMessage id="profile-department-error" tone="error">{fieldErrors.department}</FieldMessage>
              </div>
              <div className="space-y-1">
                <Label htmlFor="profile-degree" required>Degree</Label>
                <Select
                  ref={(el) => { fieldRefs.current.degree = el; }}
                  id="profile-degree"
                  name="degree"
                  value={formData.degree}
                  onChange={handleChange}
                  onBlur={handleFieldBlur}
                  required
                  aria-required="true"
                  aria-invalid={fieldErrors.degree ? 'true' : 'false'}
                  aria-describedby={fieldErrors.degree ? 'profile-degree-error' : undefined}
                  className={fieldErrors.degree ? 'border-danger focus-visible:ring-danger' : undefined}
                >
                  <option value="" disabled>Select your degree</option>
                  {DEGREE_OPTIONS.map((degree) => (
                    <option key={degree} value={degree}>{degree}</option>
                  ))}
                </Select>
                <FieldMessage id="profile-degree-error" tone="error">{fieldErrors.degree}</FieldMessage>
              </div>
              {!DEGREES_WITHOUT_SECTIONS.includes(formData.degree) && (
                <div className="space-y-1">
                  <Label htmlFor="profile-section" required>Section</Label>
                  <Select
                    ref={(el) => { fieldRefs.current.section = el; }}
                    id="profile-section"
                    name="section"
                    value={formData.section}
                    onChange={handleChange}
                    onBlur={handleFieldBlur}
                    required
                    aria-required="true"
                    aria-invalid={fieldErrors.section ? 'true' : 'false'}
                    aria-describedby={fieldErrors.section ? 'profile-section-error' : undefined}
                    className={fieldErrors.section ? 'border-danger focus-visible:ring-danger' : undefined}
                  >
                    <option value="" disabled>Select your section</option>
                    {SECTION_OPTIONS.map((section) => (
                      <option key={section} value={section}>{section}</option>
                    ))}
                  </Select>
                  <FieldMessage id="profile-section-error" tone="error">{fieldErrors.section}</FieldMessage>
                </div>
              )}
            </div>

            {user.joined_clubs?.length > 0 && (
              <div className="space-y-2">
                <p id="profile-member-clubs" className="text-sm font-medium text-text-primary">Clubs you're a member of</p>
                <ul aria-labelledby="profile-member-clubs" className="flex flex-wrap gap-2">
                  {user.joined_clubs.map((clubName) => (
                    <li key={clubName} className="inline-flex h-8 items-center px-3 rounded-full text-sm font-semibold border bg-primary/15 text-primary border-primary/40">
                      {clubName}
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-text-secondary dark:text-text-dark-secondary">Club heads add and remove members.</p>
              </div>
            )}

            {/* Clubs you want to follow section */}
            <div className="space-y-2">
              <Label htmlFor="profile-club-search">Clubs you want to follow</Label>

              {followError ? (
                <FieldMessage tone="error">{followError}</FieldMessage>
              ) : null}

              {/* Club chips */}
              <div className="flex flex-wrap gap-2 min-h-8">
                {followedClubs.map(club => (
                  <span
                    key={club.id}
                    className="inline-flex h-11 items-center gap-1 pl-3 rounded-full text-sm font-semibold border border-primary/25 bg-primary/12 text-primary transition-colors sm:h-8"
                  >
                    <span>{club.name}</span>
                    <button
                      type="button"
                      onClick={() => handleUnfollowClub(club.id)}
                      className="-mr-px flex size-11 sm:size-8 shrink-0 items-center justify-center rounded-full hover:bg-red-500/20 hover:text-danger transition-colors"
                      aria-label={`Unfollow ${club.name}`}
                    >
                      <span className="material-symbols-outlined icon-xs">close</span>
                    </button>
                  </span>
                ))}
                {followedClubs.length === 0 && (
                  <span className="text-sm text-text-secondary dark:text-text-dark-secondary italic py-1">Not following any clubs yet</span>
                )}
              </div>

              {/* Typeahead for following clubs */}
              <div className="relative">
                <SearchBar
                  id="profile-club-search"
                  type="text"
                  ariaLabel="Search clubs to follow"
                  ariaAutocomplete="list"
                  ariaExpanded={clubSearchOpen}
                  value={clubSearch}
                  onChange={(value) => {
                    setClubSearch(value);
                    setClubSearchOpen(true);
                  }}
                  onFocus={() => setClubSearchOpen(true)}
                  onBlur={() => {
                    setTimeout(() => setClubSearchOpen(false), 120);
                  }}
                  className="rounded-xl"
                  inputClassName="px-2"
                  iconClassName="bg-transparent p-0"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && matchedClubs.length > 0) {
                      e.preventDefault();
                      handleFollowClub(matchedClubs[0].id);
                    }
                  }}
                  placeholder="Type club name to follow..."
                />

                {clubSearchOpen && (
                  <div className="glass-overlay absolute z-50 mt-1 w-full rounded-xl max-h-60 overflow-y-auto">
                    {availableClubs.length === 0 && (
                      <p className="px-4 py-3 text-sm text-text-secondary dark:text-text-dark-secondary italic">You're already following every club</p>
                    )}

                    {availableClubs.length > 0 && matchedClubs.length === 0 && (
                      <p className="px-4 py-3 text-sm text-text-secondary dark:text-text-dark-secondary italic">No matching clubs found</p>
                    )}

                    {matchedClubs.map((club) => {
                      const clubIconUrl = getClubIconUrl(club);

                      return (
                      <button
                        key={club.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleFollowClub(club.id)}
                        className="w-full text-left px-4 py-2 flex items-center gap-3 hover:bg-primary/10 transition-colors text-text-primary dark:text-white text-sm"
                      >
                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0 overflow-hidden">
                          {clubIconUrl ? (
                            <img src={clubIconUrl} alt={club.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                          ) : (
                            <span className="text-primary font-bold text-xs">{getClubInitial(club)}</span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="font-medium truncate block">{club.name}</span>
                          <span className="text-xs text-text-secondary dark:text-text-dark-secondary">{club.category}</span>
                        </div>
                      </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Interests Section */}
            <div
              ref={(el) => { fieldRefs.current.interests = el; }}
              tabIndex={-1}
              className="space-y-4 focus:outline-none"
            >
              <div className="flex items-center justify-between">
                <Label htmlFor="profile-interest-input" required>Interests</Label>
                <span className="text-xs text-text-secondary dark:text-text-dark-secondary">Select at least 3</span>
              </div>

              <FieldMessage id="profile-interests-error" tone="error">{fieldErrors.interests}</FieldMessage>

              <div className="flex flex-wrap gap-2">
                {PREDEFINED_INTERESTS.map((interest) => {
                  const selected = formData.interests.some(
                    (item) => String(item).toLowerCase() === interest.toLowerCase()
                  );

                  return (
                    <button
                      key={interest}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => (selected ? handleRemoveInterest(interest) : addInterest(interest))}
                      className={`h-11 min-w-11 sm:h-8 px-3 rounded-full text-sm font-semibold border transition-colors ${selected
                        ? 'bg-primary/15 text-primary border-primary/40'
                        : 'bg-white dark:bg-[#1a2632] text-text-primary dark:text-white border-border-subtle dark:border-border-strong hover:border-primary/40'
                        }`}
                    >
                      {interest}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  id="profile-interest-input"
                  type="text"
                  aria-label="Add custom interest"
                  value={interestInput}
                  maxLength={50}
                  onChange={(e) => setInterestInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomInterest();
                    }
                  }}
                  placeholder="Add custom interest (e.g. blockchain)"
                />
                <Button
                  type="button"
                  onClick={handleAddCustomInterest}
                  variant="secondary"
                  className="border border-border-subtle"
                >
                  Add
                </Button>
              </div>

              <div className="flex flex-wrap gap-2 min-h-8">
                {formData.interests.map((interest) => (
                  <span
                    key={interest}
                    className="inline-flex h-11 items-center gap-1 pl-3 rounded-full text-sm font-semibold border border-primary/25 bg-primary/12 text-primary sm:h-8"
                  >
                    <span>{interest}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveInterest(interest)}
                      className="-mr-px flex size-11 sm:size-8 shrink-0 items-center justify-center rounded-full hover:bg-red-500/20 hover:text-danger transition-colors"
                      aria-label={`Remove ${interest}`}
                    >
                      <span className="material-symbols-outlined icon-xs">close</span>
                    </button>
                  </span>
                ))}
                {formData.interests.length === 0 && (
                  <span className="text-sm text-text-secondary dark:text-text-dark-secondary italic py-1">No interests selected yet</span>
                )}
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-center gap-2 sm:gap-4 pt-6 border-t border-border-subtle dark:border-border-strong mt-6">
              {!isIncomplete && (
                <Button type="button" variant="ghost" onClick={() => navigate('/student/dashboard')} className="text-sm font-bold text-text-secondary">
                  Cancel
                </Button>
              )}
              <Button type="submit" disabled={saving} className="px-8 text-sm font-bold">
                {saving ? 'Saving...' : isIncomplete ? 'Complete Setup & Continue' : 'Save Changes'}
                {!saving && <span className="material-symbols-outlined icon-sm">arrow_forward</span>}
              </Button>
            </div>
          </form>

        {showActivity ? (
          <StudentDashboardActivityTracker
            loadingActivities={!activities}
            activities={activities || []}
            onBrowseEvents={() => navigate('/student/calendar')}
          />
        ) : null}
        </div>
    </div>
  );
};

export default StudentProfile;
