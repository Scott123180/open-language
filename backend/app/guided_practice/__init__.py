"""Guided practice: the app says what the learner wants to say, and they work out how (012).

The package root is the only import surface outside the package, except the composition root,
`services/factory.py`. `router` is loaded on first use, so the factory and the router can depend
on each other's modules without an import cycle.
"""

__all__ = ["router"]


def __getattr__(name: str):
    if name == "router":
        from app.guided_practice.routes import router

        return router
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
