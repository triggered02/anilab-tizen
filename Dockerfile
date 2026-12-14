FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt proxy_server.py ./
RUN pip install --no-cache-dir -r requirements.txt
EXPOSE 8790
CMD ["python", "proxy_server.py"]
