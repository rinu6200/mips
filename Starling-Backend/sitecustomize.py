import os
import errno
import coverage.misc
import coverage.data

def _safe_file_be_gone(path: str) -> None:
    try:
        os.remove(path)
    except OSError as e:
        if getattr(e, "winerror", None) == 32 or e.errno in (errno.EACCES, errno.EPERM, errno.ENOENT):
            pass
        else:
            raise

coverage.misc.file_be_gone = _safe_file_be_gone
coverage.data.file_be_gone = _safe_file_be_gone
