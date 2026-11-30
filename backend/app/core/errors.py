"""Erreurs au format « problem details » (RFC 9457), messages en français."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("pilotix")


class AppError(Exception):
    def __init__(self, status: int, title: str, detail: str | None = None, errors: list | None = None, code: str | None = None):
        self.status, self.title, self.detail, self.errors, self.code = status, title, detail, errors, code


def NotFound(what: str = "Ressource") -> AppError:  # noqa: N802
    return AppError(404, "Introuvable", f"{what} introuvable.", code="not_found")


def Forbidden(detail: str = "Vous n'avez pas les droits pour cette action.") -> AppError:  # noqa: N802
    return AppError(403, "Accès refusé", detail, code="forbidden")


def BadRequest(detail: str, code: str = "bad_request") -> AppError:  # noqa: N802
    return AppError(400, "Requête invalide", detail, code=code)


def Conflict(detail: str, code: str = "conflict") -> AppError:  # noqa: N802
    return AppError(409, "Conflit", detail, code=code)


def _problem(status: int, title: str, detail: str | None, request: Request, **extra) -> JSONResponse:
    body = {"type": "about:blank", "title": title, "status": status, "detail": detail, "instance": request.url.path}
    body.update({k: v for k, v in extra.items() if v is not None})
    return JSONResponse(body, status_code=status, media_type="application/problem+json")


FIELD_MESSAGES = {
    "missing": "Champ obligatoire.",
    "string_too_short": "Texte trop court.",
    "string_too_long": "Texte trop long.",
    "value_error": "Valeur invalide.",
    "greater_than_equal": "Valeur trop petite.",
    "less_than_equal": "Valeur trop grande.",
    "int_parsing": "Nombre entier attendu.",
    "uuid_parsing": "Identifiant invalide.",
    "literal_error": "Valeur non autorisée.",
    "enum": "Valeur non autorisée.",
}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(request: Request, exc: AppError):
        return _problem(exc.status, exc.title, exc.detail, request, errors=exc.errors, code=exc.code)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError):
        errors = [
            {
                "field": ".".join(str(p) for p in e["loc"] if p not in ("body", "query", "path")),
                "message": FIELD_MESSAGES.get(e["type"], e.get("msg", "Valeur invalide.")),
            }
            for e in exc.errors()
        ]
        return _problem(422, "Données invalides", "Certains champs sont incorrects.", request, errors=errors, code="validation")

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException):
        titles = {401: "Non authentifié", 403: "Accès refusé", 404: "Introuvable", 405: "Méthode non autorisée", 429: "Trop de requêtes"}
        return _problem(exc.status_code, titles.get(exc.status_code, "Erreur"), str(exc.detail), request)

    @app.exception_handler(IntegrityError)
    async def _integrity(request: Request, exc: IntegrityError):
        log.warning("integrity_error", extra={"path": request.url.path, "error": str(exc.orig)[:300]})
        return _problem(409, "Conflit", "Cette opération entre en conflit avec des données existantes.", request, code="integrity")

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):
        log.exception("unhandled_error", extra={"path": request.url.path})
        return _problem(500, "Erreur interne", "Une erreur inattendue s'est produite. Réessayez plus tard.", request)
