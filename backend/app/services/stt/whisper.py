import contextlib
import ctypes
import os
from pathlib import Path

from app.services.stt.base import STTError, STTProvider, TranscriptionResult
from app.services.stt.confidence import aggregate_confidence

_CUDA_KEYWORDS = ("cuda", "cublas", "libcuda", "cufft", "cudnn")


def _preload_nvidia_libs() -> None:
    """Preload pip-installed CUDA .so files so ctranslate2 finds them via dlopen."""
    try:
        import nvidia  # namespace package from nvidia-*-cu12 pip packages
    except ImportError:
        return

    nvidia_root = next(iter(nvidia.__path__), None)
    if not nvidia_root:
        return

    for pkg in os.listdir(nvidia_root):
        lib_dir = os.path.join(nvidia_root, pkg, "lib")
        if not os.path.isdir(lib_dir):
            continue
        for fname in os.listdir(lib_dir):
            if fname.endswith(".so") or ".so." in fname:
                # Best-effort preload: a library that will not load here is one
                # ctranslate2 does not need on this machine.
                with contextlib.suppress(OSError):
                    ctypes.cdll.LoadLibrary(os.path.join(lib_dir, fname))


_preload_nvidia_libs()


def _compute_type_for(device: str) -> str:
    """Explicit CUDA gets float16; "auto" lets CTranslate2 pick what the resolved device supports
    (float16 on a working GPU, int8 on CPU when the GPU driver is unusable)."""
    return {"cuda": "float16", "auto": "auto"}.get(device, "int8")


class WhisperSTTProvider(STTProvider):
    def __init__(self, model_size: str = "base", device: str = "auto"):
        self._model_size = model_size
        self._device = device
        self._model = None  # lazy load

    def _get_model(self):
        if self._model is None:
            from faster_whisper import WhisperModel

            compute_type = _compute_type_for(self._device)
            self._model = WhisperModel(
                self._model_size,
                device=self._device if self._device != "auto" else "auto",
                compute_type=compute_type,
            )
        return self._model

    def _reload_cpu(self):
        from faster_whisper import WhisperModel

        self._device = "cpu"
        self._model = WhisperModel(self._model_size, device="cpu", compute_type="int8")
        return self._model

    def transcribe(self, audio_path: Path, language_hint: str | None = None) -> TranscriptionResult:
        try:
            return self._run(self._get_model(), audio_path, language_hint)
        except Exception as e:
            if self._device != "cpu" and any(k in str(e).lower() for k in _CUDA_KEYWORDS):
                return self._retry_on_cpu(audio_path, language_hint, e)
            raise STTError(str(e)) from e

    def _run(self, model, audio_path: Path, language_hint: str | None) -> TranscriptionResult:
        segments, info = model.transcribe(
            str(audio_path),
            language=language_hint,
            task="transcribe",
            beam_size=5,
        )
        segments = list(segments)
        text = " ".join(seg.text.strip() for seg in segments).strip()
        return TranscriptionResult(
            text=text,
            detected_language=info.language,
            confidence=aggregate_confidence(segments),
        )

    def _retry_on_cpu(
        self, audio_path: Path, language_hint: str | None, cuda_error: Exception
    ) -> TranscriptionResult:
        try:
            return self._run(self._reload_cpu(), audio_path, language_hint)
        except Exception as cpu_e:
            raise STTError(str(cpu_e)) from cpu_e
