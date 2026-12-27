import json
import os
import time
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from api_test_case import ApiTestCase
from app.core import storage
from app.core.rate_limit import InMemoryRateLimitMiddleware, RateLimitRule
from app.core.security import create_access_token, oauth
from app.main import app
from app.models.user import User

GOOGLE_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
GOOGLE_METADATA = {
    "_loaded_at": 1,
    "issuer": "https://accounts.google.com",
    "authorization_endpoint": "https://google.test/auth",
    "token_endpoint": "https://google.test/token",
    "id_token_signing_alg_values_supported": ["RS256"],
    "jwks": {"keys": [{**jwt.algorithms.RSAAlgorithm.to_jwk(GOOGLE_KEY.public_key(), as_dict=True), "kid": "k"}]},
}


class GoogleLoginTests(ApiTestCase):
    """The real Authlib flow; only Google's token endpoint is faked."""

    def _login(self, email, sub, verified=True):
        client = TestClient(app, base_url="https://testserver")  # the session cookie may be Secure
        with patch.dict(oauth.google.server_metadata, GOOGLE_METADATA):
            started = client.get("/api/auth/login", follow_redirects=False)
            query = parse_qs(urlsplit(started.headers["location"]).query)
            now = int(time.time())
            id_token = jwt.encode(
                {
                    "iss": "https://accounts.google.com", "aud": oauth.google.client_id, "iat": now, "exp": now + 60,
                    "nonce": query["nonce"][0], "sub": sub, "email": email, "email_verified": verified, "name": "N",
                },
                GOOGLE_KEY, algorithm="RS256", headers={"kid": "k"},
            )

            async def token_endpoint(_client, request, **kwargs):
                body = {"access_token": "a", "token_type": "Bearer", "expires_in": 60, "id_token": id_token}
                return httpx.Response(200, json=body, request=request)

            with patch.object(httpx.AsyncClient, "send", token_endpoint):
                return client.get(f"/api/auth/callback?code=c&state={query['state'][0]}", follow_redirects=False)

    def _user(self, email):
        self.db.expire_all()
        return self.db.query(User).filter(User.email == email).one_or_none()

    def _student(self):
        user = self._add_user()
        user.email = f"{uuid4().hex}2024@ssn.edu.in"
        self.db.commit()
        return user.email

    def test_first_login_binds_the_google_account_and_it_follows_the_user(self):
        email, new_email, sub = self._student(), f"new{uuid4().hex}2024@ssn.edu.in", uuid4().hex
        with patch.dict(os.environ, {"ACCESS_TOKEN_SAMESITE": "none"}):
            response = self._login(email, sub)
        self.assertNotIn("error=", response.headers["location"])
        self.assertIn("samesite=lax", response.headers["set-cookie"].lower())
        self.assertEqual(self._user(email).google_sub, sub)

        self.assertEqual(self._login(new_email, sub).status_code, 302)
        self.assertIsNone(self._user(new_email))
        self.assertEqual(self._user(email).google_sub, sub)

        self.assertEqual(self._login(new_email, uuid4().hex).status_code, 302)
        self.assertIsNotNone(self._user(new_email).google_sub)

    def test_another_google_account_with_the_same_email_is_refused(self):
        email = self._student()
        self._login(email, "first")
        with self.assertLogs("security.audit") as logs:
            response = self._login(email, "second")
        self.assertIn("/login?error=google_account_changed", response.headers["location"])
        self.assertNotIn("access_token", response.cookies)
        self.assertEqual(self._user(email).google_sub, "first")
        self.assertIn("auth.oauth.google_sub_mismatch", logs.output[0])

    def test_unverified_email_is_refused(self):
        email = self._student()
        for verified in (False, "true", None):
            response = self._login(email, "s", verified)
            self.assertIn("/login?error=login_failed", response.headers["location"], verified)
            self.assertNotIn("access_token", response.cookies)
        self.assertIsNone(self._user(email).google_sub)

    def test_logout_needs_a_post_and_revokes_the_token(self):
        headers = {"Cookie": f"access_token={create_access_token({'user_id': self._add_user().id})}"}
        client = TestClient(app)
        client.get("/api/auth/logout", headers=headers)
        self.assertEqual(client.get("/api/auth/me", headers=headers).status_code, 200)
        response = client.post("/api/auth/logout", headers=headers)
        self.assertEqual(response.status_code, 204)
        self.assertIn('access_token=""', response.headers["set-cookie"])
        self.assertEqual(client.get("/api/auth/me", headers=headers).status_code, 401)


class StorageAndRequestTests(unittest.TestCase):
    def test_unsafe_storage_paths_make_no_request(self):
        env = {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "k", "SUPABASE_STORAGE_BUCKET": "b"}
        with patch.dict(os.environ, env), patch.object(httpx, "post") as post, patch.object(httpx, "delete") as delete:
            for path in ("../other/x", "a/../../x", "a/./x", "a//x", "a/.."):
                with self.assertRaises(RuntimeError, msg=path):
                    storage.delete_storage_object(path)
                with self.assertRaises(RuntimeError, msg=path):
                    storage.upload_storage_object(path, b"x", "image/png")
            prefix = "https://x.supabase.co/storage/v1/object/public/b/"
            for path in ("../x", "a/%2e%2e/%2e%2e/x", "a%2f..%2fx"):
                self.assertIsNone(storage.extract_storage_object_path_from_public_url(prefix + path), path)
            self.assertEqual(storage.extract_storage_object_path_from_public_url(prefix + "a/b.c..d"), "a/b.c..d")
        post.assert_not_called()
        delete.assert_not_called()

    def test_rate_limit_forgets_idle_clients_only(self):
        short = RateLimitRule("/a", 1, 10, frozenset({"GET"}))
        long = RateLimitRule("/b", 1, 60, frozenset({"GET"}))
        limiter = InMemoryRateLimitMiddleware(None, [short, long])
        with patch("app.core.rate_limit.time.time") as clock:
            for now, key, rule in ((1000, "idle", long), (1050, "busy", long), (1070, "new", short)):
                clock.return_value = now
                limiter._seconds_to_wait(key, rule)
            self.assertEqual(set(limiter._events), {"busy", "new"})
            self.assertGreater(limiter._seconds_to_wait("busy", long), 0)

    def test_a_forged_forwarded_address_is_not_logged(self):
        app.middleware_stack = None
        headers = {"X-Forwarded-For": "1.2.3.4, 203.0.113.7"}
        with self.assertLogs("security.audit") as logs, self.assertLogs("app.routers.auth", "ERROR"):
            TestClient(app).get("/api/auth/callback?error=denied", headers=headers)
        self.assertEqual(json.loads(logs.records[0].getMessage())["client_ip"], "203.0.113.7")


if __name__ == "__main__":
    unittest.main()
