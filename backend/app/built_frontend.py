"""The built frontend, one page whose addresses exist only in the browser's router."""

from os import PathLike, stat_result
from pathlib import Path, PurePath

from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException
from starlette.responses import Response
from starlette.types import Scope

PAGE = "index.html"
API_FOLDER = "api"
ASSETS_FOLDER = "assets"
OUTSIDE = ".."
NOT_FOUND = 404
ALWAYS_REVALIDATE = "no-cache"
"""The page names the scripts of its build, so an old copy would ask for files that are gone."""


class BuiltFrontend(StaticFiles):
    """Serves the files of the build, and the page for every address that is not a file's.

    So a reload of `/chat/5` opens that chat (012 FR-067).
    """

    def __init__(self, build: Path) -> None:
        super().__init__(directory=str(build), html=True)

    async def get_response(self, path: str, scope: Scope) -> Response:
        if _folder_of(path) == API_FOLDER:
            raise HTTPException(NOT_FOUND)
        try:
            return await super().get_response(path, scope)
        except HTTPException as error:
            if error.status_code != NOT_FOUND or not _is_page_address(path):
                raise
        return await super().get_response(PAGE, scope)

    def file_response(
        self, full_path: PathLike, stat_result: stat_result, scope: Scope, status_code: int = 200
    ) -> Response:
        response = super().file_response(full_path, stat_result, scope, status_code)
        if PurePath(full_path).name == PAGE:
            response.headers["Cache-Control"] = ALWAYS_REVALIDATE
        return response


def _is_page_address(path: str) -> bool:
    """A missing script must stay missing: as HTML, it would fail in a way nobody understands."""
    return _folder_of(path) not in (ASSETS_FOLDER, OUTSIDE) and "." not in PurePath(path).name


def _folder_of(path: str) -> str:
    return next(iter(PurePath(path).parts), "")
