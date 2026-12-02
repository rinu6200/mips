import time

from fastapi import Request


async def process_time_middleware(request: Request, call_next):
    start_time = time.perf_counter()

    response = await call_next(request)

    process_time = time.perf_counter() - start_time

    response.headers["X-Process-Time"] = f"{process_time:.4f}"

    print(
        f"{request.method} {request.url.path} "
        f"completed in {process_time:.4f} seconds"
    )

    return response