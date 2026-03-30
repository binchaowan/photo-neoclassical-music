# Photo to Neoclassical Music

上傳一張照片，根據畫面的色彩、明暗、紋理、冷暖與構圖平衡，生成一段約 30 秒的新古典純音樂。

## 功能

- 公開網頁上傳照片
- 先做圖片視覺特徵分析
- 生成約 30 秒 WAV 音樂
- Python 後端不可用時，自動改用瀏覽器本地合成
- 可部署到 Render、Railway 或任何可執行 Python 的主機

## 本機啟動

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

預設網址：

- `http://127.0.0.1:8000`

## 公開部署

這個專案已支援平台注入 `PORT` 環境變數，並預設監聽 `0.0.0.0`，可直接部署到 Render / Railway。

### Render

1. 把專案推上 GitHub
2. 在 Render 建立新的 `Web Service`
3. Build Command:

```bash
pip install -r requirements.txt
```

4. Start Command:

```bash
python app.py
```

### Railway

1. 匯入 GitHub 專案
2. Start Command 設成：

```bash
python app.py
```

## 環境變數

- `PORT`: 部署平台提供的連接埠
- `HOST`: 可選，預設 `0.0.0.0`
- `MAX_IMAGE_BYTES`: 可選，預設 `8388608`
