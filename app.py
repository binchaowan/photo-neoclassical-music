import base64
import json
import mimetypes
import os
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path

from PIL import Image, UnidentifiedImageError

from image_to_music import generate_music_payload


HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", "8000"))
BASE_DIR = Path(__file__).resolve().parent
MAX_IMAGE_BYTES = int(os.getenv("MAX_IMAGE_BYTES", str(8 * 1024 * 1024)))

STATIC_FILES = {
    "/": "index.html",
    "/index.html": "index.html",
    "/script.js": "script.js",
    "/style.css": "style.css",
}


class ImageToMusicHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        target = STATIC_FILES.get(self.path)
        if target is None:
            self.send_error(HTTPStatus.NOT_FOUND, "找不到頁面")
            return

        file_path = BASE_DIR / target
        if not file_path.exists():
            self.send_error(HTTPStatus.NOT_FOUND, "檔案不存在")
            return

        content = file_path.read_bytes()
        mime_type, _ = mimetypes.guess_type(str(file_path))
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mime_type or "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_POST(self):
        if self.path != "/generate":
            self.send_error(HTTPStatus.NOT_FOUND, "找不到 API")
            return

        try:
            body = self._read_json_body()
            image = decode_image_from_payload(body)
            prompt_style = str(body.get("prompt_style", "")).strip()
            result = generate_music_payload(image, prompt_style=prompt_style)
            wav_base64 = base64.b64encode(result.pop("audio_bytes")).decode("ascii")
            payload = {
                **result,
                "audio_base64": wav_base64,
            }
            self._send_json(payload)
        except ValueError as error:
            self._send_json({"error": str(error)}, status=HTTPStatus.BAD_REQUEST)
        except UnidentifiedImageError:
            self._send_json({"error": "無法辨識圖片格式"}, status=HTTPStatus.BAD_REQUEST)
        except Exception as error:
            self._send_json({"error": f"生成失敗：{error}"}, status=HTTPStatus.INTERNAL_SERVER_ERROR)

    def log_message(self, format, *args):
        return

    def _read_json_body(self):
        content_length = int(self.headers.get("Content-Length", "0"))
        if content_length <= 0:
            raise ValueError("請提供請求內容")
        if content_length > MAX_IMAGE_BYTES * 2:
            raise ValueError("請求過大，請改用較細的圖片")
        raw_body = self.rfile.read(content_length)
        try:
            return json.loads(raw_body.decode("utf-8"))
        except json.JSONDecodeError as error:
            raise ValueError(f"JSON 解析失敗：{error.msg}") from error

    def _send_json(self, payload, status=HTTPStatus.OK):
        content = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)


def decode_image_from_payload(body):
    image_data_url = body.get("image_data_url")
    if not image_data_url:
        raise ValueError("缺少圖片資料")

    if "," not in image_data_url:
        raise ValueError("圖片資料格式不正確")

    _, encoded = image_data_url.split(",", 1)
    try:
        image_bytes = base64.b64decode(encoded)
    except ValueError as error:
        raise ValueError("圖片 Base64 解碼失敗") from error

    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("圖片太大，請上傳 8MB 以下相片")

    try:
        image = Image.open(BytesIO(image_bytes))
        image.load()
        return image
    except UnidentifiedImageError:
        raise
    except Exception as error:
        raise ValueError(f"圖片讀取失敗：{error}") from error


def run_server():
    server = ThreadingHTTPServer((HOST, PORT), ImageToMusicHandler)
    print(f"Photo to Neoclassical Music Web App 已啟動: http://{HOST}:{PORT}")
    server.serve_forever()


if __name__ == "__main__":
    run_server()
