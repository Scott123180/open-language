"""What every writer of structured answers may have to say about them."""


class UnusableAnswerError(Exception):
    """The model answered every time, but never with something the learner can be shown."""
