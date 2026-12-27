import unittest
from urllib.parse import urlencode

from api_test_case import ApiTestCase
from app.models.club_member import ClubMember
from app.utils.academic_year import get_effective_academic_year


class StudentSearchApiTests(ApiTestCase):
    # Real students may exist in this database, so every test student gets this department.
    DEPARTMENT = "Search Test Dept"

    def _add_student(self, name, **values):
        student = self._add_user()
        for field, value in {"name": name, "department": self.DEPARTMENT, **values}.items():
            setattr(student, field, value)
        self.db.flush()
        return student

    def _search(self, user=None, **params):
        query = urlencode({"department": self.DEPARTMENT, **params})
        response = self._send("GET", user or self.admin, f"/api/users/students?{query}", None)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def _names(self, **params):
        return [student["name"] for student in self._search(**params)["students"]]

    def test_matches_part_of_any_field_in_any_case(self):
        self._add_student("Priya Dev", email="pd-one@test.local", register_number="3122-22 5001999")
        self._add_student(None, register_number=None)

        for q in ("PRIYA", "  ya de ", "PD-One", "3122-22", "31222250", "search test"):
            self.assertIn("Priya Dev", self._names(q=q), q)
        self.assertEqual(self._names(q="priya  dev"), [])

    def test_special_characters_match_only_themselves(self):
        self._add_student("100% Sure")
        self._add_student("under_score")
        self._add_student("back\\slash")
        self._add_student("for/ward")
        self._add_student("Plain")

        for q, expected in (("%", "100% Sure"), ("r_s", "under_score"), ("\\", "back\\slash"), ("/", "for/ward")):
            self.assertEqual(self._names(q=q), [expected], q)

    def test_sorted_by_name_or_email_ignoring_case(self):
        self._add_student("bala")
        self._add_student("Chitra")
        self._add_student(None, email="b@test.local")
        self._add_student("  Arun")
        self._add_student("", email="d@test.local")

        self.assertEqual(self._names(), ["  Arun", None, "bala", "Chitra", ""])

    def test_limit_defaults_to_50_and_total_counts_every_match(self):
        for number in range(55):
            self._add_student(f"Student {number:02}")

        result = self._search()
        self.assertEqual((result["total"], len(result["students"])), (55, 50))
        self.assertEqual(self._names(limit=2), ["Student 00", "Student 01"])

    def test_limit_applies_after_the_year_filter(self):
        passout = get_effective_academic_year()
        for number in range(3):
            self._add_student(f"A final year {number}", degree="B.E.", batch=str(passout))
            self._add_student(f"B third year {number}", degree="B.E.", batch=str(passout + 1))

        result = self._search(year="III", limit=2)

        self.assertEqual([student["name"] for student in result["students"]], ["B third year 0", "B third year 1"])
        self.assertEqual({student["year"] for student in result["students"]}, {"III"})
        self.assertEqual(result["total"], 3)

    def test_leaves_out_members_of_the_excluded_club(self):
        member = self._add_student("Member")
        self._add_student("Outsider")
        self.db.add(ClubMember(club_id=self.club.id, user_id=member.id))
        self.db.flush()

        self.assertEqual(self._names(exclude_club_id=self.club.id), ["Outsider"])
        self.assertEqual(self._names(), ["Member", "Outsider"])

    def test_another_clubs_members_cannot_be_probed(self):
        other_admin = self._add_user("CLUB_ADMIN")
        url = f"/api/users/students?exclude_club_id={self.club.id}"
        self.assertEqual(self._send("GET", other_admin, url, None).status_code, 403)

    def test_only_people_who_manage_a_club_can_search(self):
        delegate = self._add_user(member=True)
        self.db.query(ClubMember).filter(ClubMember.user_id == delegate.id).update({"is_delegated_admin": True})
        self._add_student("Volunteer")

        self.assertEqual([student["name"] for student in self._search(delegate)["students"]], ["Volunteer"])
        for user in (self._add_user(), self._add_user(member=True)):
            self.assertEqual(self._send("GET", user, "/api/users/students", None).status_code, 403)


if __name__ == "__main__":
    unittest.main()
