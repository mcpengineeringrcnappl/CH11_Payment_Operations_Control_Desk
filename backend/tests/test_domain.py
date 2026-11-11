import unittest
from copy import deepcopy

from app.domain import DomainError, authenticate, authorize, check_checker, payment_fixtures, preview_action


class PaymentPolicyTests(unittest.TestCase):
    def test_preview_is_side_effect_free(self):
        payment = payment_fixtures()[0]
        before = deepcopy(payment)
        preview = preview_action(payment, "hold", "Investigate reference mismatch")
        self.assertEqual(payment, before)
        self.assertEqual(preview["to_status"], "held")
        self.assertEqual(preview["expected_version"], 1)

    def test_verified_held_payment_can_be_released(self):
        preview = preview_action(payment_fixtures()[1], "release", "Documents reviewed independently")
        self.assertEqual(preview["to_status"], "ready")

    def test_blocked_beneficiary_cannot_be_released(self):
        with self.assertRaises(DomainError) as caught:
            preview_action(payment_fixtures()[3], "release", "Attempt a restricted release")
        self.assertEqual(caught.exception.category, "beneficiary_restricted")

    def test_unverified_beneficiary_cannot_be_released(self):
        payment = payment_fixtures()[2]
        payment["status"] = "held"
        with self.assertRaises(DomainError):
            preview_action(payment, "release", "Attempt release before verification")

    def test_settled_payments_cannot_change(self):
        for action in ("hold", "release"):
            with self.assertRaises(DomainError):
                preview_action(payment_fixtures()[4], action, "Attempt to modify settled record")

    def test_analyst_cannot_decide(self):
        with self.assertRaises(DomainError):
            check_checker(authenticate("demo-analyst"), "someone-else", "treasury-us")

    def test_admin_cannot_decide_own_proposal(self):
        with self.assertRaises(DomainError) as caught:
            check_checker(authenticate("demo-admin"), "demo-admin", "treasury-us")
        self.assertEqual(caught.exception.category, "separation_of_duties")

    def test_independent_approver_can_decide(self):
        check_checker(authenticate("demo-approver"), "demo-analyst", "treasury-us")

    def test_cross_workspace_access_rejected(self):
        with self.assertRaises(DomainError):
            authorize(authenticate("demo-analyst"), "treasury-eu")

    def test_auditor_and_approver_cannot_propose(self):
        for actor in ("demo-auditor", "demo-approver"):
            with self.assertRaises(DomainError):
                authorize(authenticate(actor), "treasury-us", "propose")

    def test_strict_action_and_reason(self):
        for action, reason in (("send_money", "Attempt unsupported money movement"), ("hold", "short"), ("hold", " " * 20), ("hold", "x" * 501)):
            with self.assertRaises(DomainError):
                preview_action(payment_fixtures()[0], action, reason)

    def test_unknown_identity(self):
        with self.assertRaises(DomainError):
            authenticate("forged-token")

    def test_amounts_are_integer_minor_units_and_tokens_are_synthetic(self):
        for payment in payment_fixtures():
            self.assertIsInstance(payment["amount_minor"], int)
            self.assertTrue(payment["beneficiary"]["account_token"].startswith("demo_account_"))
            self.assertTrue(payment["source"].startswith("sandbox://"))


if __name__ == "__main__":
    unittest.main()