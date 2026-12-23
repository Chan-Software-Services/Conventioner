FROM python:3.12-slim

WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y \
    gcc \
    wget \
    && rm -rf /var/lib/apt/lists/*

# Install gosu for running commands as non-root user
RUN wget -O /usr/local/bin/gosu "https://github.com/tianon/gosu/releases/download/1.17/gosu-$(dpkg --print-architecture)" \
    && chmod +x /usr/local/bin/gosu \
    && gosu --version

# Upgrade pip to latest version (suppresses the notice)
RUN pip install --upgrade pip --no-cache-dir

# Copy requirements first for better caching
COPY requirements.txt requirements-floorplan-solver.txt ./
RUN pip install --no-cache-dir -r requirements.txt -r requirements-floorplan-solver.txt

# Create a non-root user (suppresses the root user warning)
RUN useradd -m -u 1000 appuser && \
    chown -R appuser:appuser /app

# Copy application code
COPY --chown=appuser:appuser . .

# Copy and set up entrypoint script
COPY --chown=appuser:appuser docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

# Create necessary directories with proper permissions
RUN mkdir -p flask_session && \
    chown -R appuser:appuser flask_session

# Expose port
EXPOSE 5001

# Set environment variables
# FLASK_APP only. There is deliberately no FLASK_ENV: nothing in this codebase reads it and Flask
# has not since 2.3, but this image used to export `development`, and any control keyed on it
# therefore read `development` on every deployment built from here. That is the shape of both
# vulnerabilities the boot check in app.py exists to close. An unset variable cannot be keyed on.
ENV FLASK_APP=app.py
ENV PYTHONUNBUFFERED=1

# Set entrypoint
ENTRYPOINT ["/docker-entrypoint.sh"]

# Run Flask with HTTPS
CMD ["flask", "run", "--host=0.0.0.0", "--port=5001", "--cert=adhoc"]
