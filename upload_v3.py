from adaption import Adaption
from dotenv import load_dotenv
import os

load_dotenv()

if not os.getenv("ADAPTION_API_KEY"):
    raise RuntimeError("Adaption API key not found in .env")

client = Adaption()

dataset = client.datasets.upload_file(
    "SmartBuild_AI_Adaption_V3.csv"
)

print("\nUpload request submitted.")
print(dataset)
