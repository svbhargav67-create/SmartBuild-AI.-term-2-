import csv
import json
import re
from collections import Counter
from pathlib import Path

INPUT_FILE = Path("SmartBuild_AI_Dataset_V2.csv")
OUTPUT_FILE = Path("SmartBuild_AI_Adaption_V2.csv")

def detect_language(text):
    if re.search(r"[\u0C80-\u0CFF]", text):
        return "Kannada"
    if re.search(r"[\u0900-\u097F]", text):
        return "Hindi"
    if re.search(r"[\u0B80-\u0BFF]", text):
        return "Tamil"
    if re.search(r"[\u0C00-\u0C7F]", text):
        return "Telugu"
    return "English"

if not INPUT_FILE.exists():
    raise FileNotFoundError(f"Cannot find {INPUT_FILE}")

with INPUT_FILE.open("r", encoding="utf-8-sig", newline="") as f:
    reader = csv.DictReader(f)
    rows = list(reader)

required = {
    "complaint_id",
    "complaint_text",
    "category",
    "urgency",
    "building_type",
    "recommended_action",
    "expected_resolution",
    "data_source",
}

if not rows:
    raise ValueError("The input CSV has no data rows.")

missing_columns = required - set(rows[0].keys())
if missing_columns:
    raise ValueError(f"Missing columns: {sorted(missing_columns)}")

language_counts = Counter()
fallback_count = 0
output_rows = []

for row in rows:
    complaint = (row.get("complaint_text") or "").strip()
    if not complaint:
        continue

    language = detect_language(complaint)
    language_counts[language] += 1

    action = (row.get("recommended_action") or "").strip()
    resolution = (row.get("expected_resolution") or "").strip()

    # Avoid treating translated complaint text as a maintenance action.
    if re.search(r"[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0CFF]", action):
        action = resolution
        fallback_count += 1

    prompt = (
        f"Language: {language}\n"
        f"Building type: {row.get('building_type', '')}\n"
        f"Resident complaint: {complaint}\n"
        "Identify the complaint category and urgency, then provide "
        "a practical recommended maintenance response."
    )

    completion = {
        "category": row.get("category", ""),
        "urgency": row.get("urgency", ""),
        "recommended_action": action,
        "expected_resolution": resolution,
        "language_detected": language,
        "data_source": "synthetic",
        "original_complaint_id": row.get("complaint_id", ""),
    }

    output_rows.append({
        "prompt": prompt,
        "completion": json.dumps(completion, ensure_ascii=False),
    })

with OUTPUT_FILE.open("w", encoding="utf-8-sig", newline="") as f:
    writer = csv.DictWriter(f, fieldnames=["prompt", "completion"])
    writer.writeheader()
    writer.writerows(output_rows)

print("\nDataset preparation complete.")
print("Original rows:", len(rows))
print("Output rows:", len(output_rows))
print("Rows using fallback action:", fallback_count)
print("Detected language counts:")
for language, count in sorted(language_counts.items()):
    print(f"  {language}: {count}")
print("\nOutput file:", OUTPUT_FILE.resolve())
print("\nOriginal V2 file was not modified.")