from typing import Any, Dict, Optional

import httpx


class HttpClient:
    def __init__(
        self,
        base_url: str,
        token: Optional[str] = None,
        timeout: int = 30,
    ):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

        self.default_headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
        }

        if token:
            self.default_headers["Authorization"] = f"Bearer {token}"


    async def request(
        self,
        method: str,
        endpoint: str,
        *,
        json: Optional[Dict[str, Any]] = None,
        params: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        """
        Send an HTTP request and return a standardized response.

        Returns:
            {
                "success": bool,
                "status_code": int,
                "data": Any,
                "message": str | None
            }
        """
        url = f"{self.base_url}/{endpoint.lstrip('/')}"

        request_headers = {
            **self.default_headers,
            **(headers or {}),
        }

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.request(
                    method=method.upper(),
                    url=url,
                    json=json,
                    params=params,
                    headers=request_headers,
                )

            try:
                payload = response.json() if response.text else None
            except ValueError:
                payload = response.text

            if response.is_success:
                return {
                    "success": True,
                    "status_code": response.status_code,
                    "data": payload,
                    "message": None,
                }

            return {
                "success": False,
                "status_code": response.status_code,
                "data": payload,
                "message": response.reason_phrase,
            }

        except httpx.RequestError as e:
            return {
                "success": False,
                "status_code": 503,
                "data": None,
                "message": f"Unable to connect to remote server: {str(e)}",
            }

        except Exception as e:
            return {
                "success": False,
                "status_code": 500,
                "data": None,
                "message": str(e),
            }

    async def get(self, endpoint: str, **kwargs):
        return await self.request("GET", endpoint, **kwargs)

    async def post(self, endpoint: str, **kwargs):
        return await self.request("POST", endpoint, **kwargs)

    async def put(self, endpoint: str, **kwargs):
        return await self.request("PUT", endpoint, **kwargs)

    async def patch(self, endpoint: str, **kwargs):
        return await self.request("PATCH", endpoint, **kwargs)

    async def delete(self, endpoint: str, **kwargs):
        return await self.request("DELETE", endpoint, **kwargs)