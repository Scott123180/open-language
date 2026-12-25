"""A MeaningCheck without a model, for tests that are not about the check."""

from app.guided_practice.services.meaning_check import MeaningCheck, MeaningQuestion
from app.guided_practice.services.storage import CheckResult


class AcceptEveryAttempt(MeaningCheck):
    def check(self, question: MeaningQuestion) -> CheckResult | None:
        return None
