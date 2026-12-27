import unittest
from datetime import timedelta
from uuid import UUID, uuid4

from sqlalchemy import event as sa_event

from api_test_case import ApiTestCase
from app.models.club import Club
from app.models.club_member import ClubMember
from app.models.rsvp import RSVP
from app.utils.common import current_ist_datetime


class StudentHistoryApiTests(ApiTestCase):
    def _event_ended(self, hours_ago, **values):
        end = current_ist_datetime() - timedelta(hours=hours_ago)
        return self._add_event(**{"start_time": end - timedelta(hours=2), "end_time": end, **values})

    def _attend(self, user, *events, role=None):
        for event in events:
            self.db.add(RSVP(user_id=user.id, event_id=event.id, attended=True, attendance_role=role))
        self.db.flush()

    def _get(self, user, path):
        response = self._send("GET", user, path, None)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def _members(self):
        return self._get(self.admin, f"/api/clubs/{self.club.id}/members")

    def _active(self):
        return {UUID(member["user_id"]) for member in self._members()["members"] if member["is_active"]}

    # Activity tracker

    def test_activity_has_a_role_per_event_newest_first(self):
        student = self._add_user()
        for days, title, role in ((2, "Middle", "VOLUNTEER"), (3, "Oldest", None), (1, "Newest", "CLUB_MEMBER")):
            self._attend(student, self._event_ended(days * 24, title=title), role=role)
        self.db.add(RSVP(user_id=student.id, event_id=self.event.id))  # registered, never attended
        self._attend(self._add_user(), self.event)

        activity = self._get(student, "/api/rsvp/rsvps/me/activity")

        self.assertEqual(
            [(row["event_name"], row["role"]) for row in activity],
            [("Newest", "CLUB_MEMBER"), ("Middle", "VOLUNTEER"), ("Oldest", "PARTICIPANT")],
        )

    # Calendar

    def test_all_events_marks_only_the_callers_registrations(self):
        student, other = self._add_user(), self._add_user()
        mine, theirs = self._add_event(), self._add_event()
        self.db.add_all([RSVP(user_id=student.id, event_id=mine.id), RSVP(user_id=other.id, event_id=theirs.id)])
        self.db.flush()

        rows = {UUID(row["id"]): row for row in self._get(student, "/api/events/all")}

        self.assertIs(rows[mine.id]["is_rsvped"], True)
        self.assertIs(rows[theirs.id]["is_rsvped"], False)

    # Clubs on the profile

    def test_joined_clubs_follow_membership_and_renames(self):
        student = self._add_user()
        joined = lambda: self._get(student, "/api/auth/me")["joined_clubs"]
        members = f"/api/clubs/{self.club.id}/members"

        self.assertEqual(joined(), [])
        self.assertEqual(self._post(self.admin, members, {"user_id": str(student.id)}).status_code, 201)
        self.assertEqual(joined(), ["Test Club"])
        self._send("PUT", self.admin, f"/api/clubs/{self.club.id}", {"name": "New Name"})
        self.assertEqual(joined(), ["New Name"])
        self.assertEqual(self._get(student, f"/api/users/{student.id}")["joined_clubs"], ["New Name"])
        self._send("DELETE", self.admin, f"{members}/{student.id}", None)
        self.assertEqual(joined(), [])

    def test_joined_clubs_are_sorted_without_repeats(self):
        clubs = [Club(id=uuid4(), name=name, category="TECH", admin_id=self._add_user("CLUB_ADMIN").id) for name in ("zebra", " Robotics ", "robotics", "Alpha")]
        self.db.add_all(clubs)
        self.db.flush()
        student = self._add_user()
        self.db.add_all([ClubMember(club_id=club.id, user_id=student.id) for club in clubs])
        self.db.flush()

        joined = self._get(student, "/api/auth/me")["joined_clubs"]

        self.assertEqual([name.lower() for name in joined], ["alpha", "robotics", "zebra"])

    # Clubs a user manages

    def test_managed_clubs_have_a_fixed_order(self):
        owned = [Club(id=uuid4(), name=name, category="TECH", admin_id=self._add_user("CLUB_ADMIN").id) for name in ("Zebra", "Alpha")]
        self.db.add_all(owned)
        self.db.flush()
        delegate = self._add_user()
        self.db.add_all([ClubMember(club_id=club.id, user_id=delegate.id, is_delegated_admin=True) for club in owned])
        self.db.flush()

        managed = lambda user: [club["name"] for club in self._get(user, "/api/auth/me")["managed_clubs"]]
        self.assertEqual(managed(self.admin), ["Test Club"])
        self.assertEqual(managed(delegate), ["Alpha", "Zebra"])

    # Active members

    def test_active_means_attended_both_of_the_last_two_finished_events(self):
        old, previous, last = (self._event_ended(hours) for hours in (72, 48, 1))
        both, only_last, only_previous, never = (self._add_user(member=True) for _ in range(4))
        self._attend(both, previous, last)
        self._attend(only_last, old, last)
        self._attend(only_previous, old, previous, self.event)  # self.event is still running
        self._attend(self._add_user(), previous, last)  # not a member
        self.db.add_all([RSVP(user_id=never.id, event_id=event.id) for event in (previous, last)])  # did not turn up
        self.db.flush()

        self.assertEqual(self._active(), {both.id})
        self.assertEqual(self._members()["active_event_count"], 2)

    def test_event_where_nobody_was_marked_is_skipped(self):
        member = self._add_user(member=True)
        self._attend(member, self._event_ended(72), self._event_ended(48))
        unmarked = self._event_ended(1)
        self.db.add(RSVP(user_id=member.id, event_id=unmarked.id, attended=False))
        self.db.flush()

        self.assertEqual(self._active(), {member.id})

    def test_nobody_is_active_with_fewer_than_two_counted_events(self):
        member = self._add_user(member=True)
        self.assertEqual(self._members()["active_event_count"], 0)

        other_club = Club(id=uuid4(), name="Other Club", category="TECH", admin_id=self._add_user("CLUB_ADMIN").id)
        self.db.add(other_club)
        self.db.flush()
        self._attend(member, self._event_ended(5), self._event_ended(9, club_id=other_club.id), self.event)

        self.assertEqual(self._members()["active_event_count"], 1)
        self.assertEqual(self._active(), set())

    def test_events_with_the_same_time_have_a_fixed_order(self):
        end = current_ist_datetime() - timedelta(hours=1)
        events = [self._add_event(id=UUID(int=n), start_time=end, end_time=end) for n in (3, 1, 2)]
        first_two, others = self._add_user(member=True), self._add_user(member=True)
        self._attend(first_two, events[1], events[2])
        self._attend(others, events[0], events[2])

        self.assertEqual(self._active(), {first_two.id})

    def test_newly_added_member_already_has_their_status(self):
        student = self._add_user()
        self._attend(student, self._event_ended(48), self._event_ended(1))

        added = self._post(self.admin, f"/api/clubs/{self.club.id}/members", {"user_id": str(student.id)})

        self.assertTrue(added.json()["is_active"])
        self.assertEqual(self._active(), {student.id})

    def test_member_list_query_count_does_not_grow(self):
        events = [self._event_ended(48), self._event_ended(1)]

        def add_members_and_count_queries(count):
            for _ in range(count):
                self._attend(self._add_user(member=True), *events)
            self.db.expire_all()
            statements = []

            def record(conn, cursor, statement, *_):
                if statement.startswith("SELECT"):
                    statements.append(statement)

            sa_event.listen(self.connection, "before_cursor_execute", record)
            try:
                self.assertEqual(len(self._active()), len(self._members()["members"]))
            finally:
                sa_event.remove(self.connection, "before_cursor_execute", record)
            return len(statements)

        self.assertEqual(add_members_and_count_queries(1), add_members_and_count_queries(20))

    # Event times are IST

    def test_feed_and_counts_compare_event_times_in_ist(self):
        now = current_ist_datetime()
        student = self._add_user()
        ended = self._event_ended(1)
        soon = self._add_event(start_time=now + timedelta(hours=1), end_time=now + timedelta(hours=2))
        self.db.add_all([RSVP(user_id=student.id, event_id=event.id) for event in (ended, soon)])
        self.db.flush()
        before = self._get(self._add_user(), "/api/events/feed")

        feed = self._get(student, "/api/events/feed")
        ids = {event["id"] for event in feed["events"]}
        self.assertNotIn(str(ended.id), ids)
        self.assertLessEqual({str(self.event.id), str(soon.id)}, ids)  # running, upcoming
        self.assertEqual(feed["registered_count"], 1)
        scores = {event["id"]: event["recommendation_score"] for event in feed["events"]}
        self.assertEqual(scores[str(self.event.id)], 0)  # no "starts soon" bonus once it has started

        this_week = self._get(student, "/api/events/feed?starts_within_days=7")
        week_ids = {event["id"] for event in this_week["events"]}
        self.assertIn(str(soon.id), week_ids)
        self.assertNotIn(str(self.event.id), week_ids)  # already started

        self._add_event(start_time=now - timedelta(hours=1))
        self._add_event(start_time=now + timedelta(days=7, hours=1), end_time=now + timedelta(days=8))
        self._add_event(start_time=now + timedelta(days=6, hours=23), end_time=now + timedelta(days=8))
        after = self._get(student, "/api/events/feed")
        self.assertEqual(after["upcoming_week_count"], before["upcoming_week_count"] + 1)

    def test_recent_registrations_stay_on_utc(self):
        self.db.add(RSVP(user_id=self._add_user().id, event_id=self.event.id))
        self.db.flush()

        self.assertEqual(self._get(self.admin, f"/api/events/{self.event.id}")["recent_activity"], 1)


if __name__ == "__main__":
    unittest.main()
