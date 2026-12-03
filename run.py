"""Run the local Eventlane prototype."""
import uvicorn

if __name__ == "__main__":
    uvicorn.run("eventlane.api:app", host="127.0.0.1", port=8000)
