import csv
import os

OUTPUT_FILE = "SmartBuild_AI_Adaption_V3.csv"

# Each scenario is:
# ID, complaint, category, urgency, recommended action, expected resolution

SCENARIOS = [
    ("S001", "Water is leaking from the bathroom ceiling.", "plumbing", "High", "Inspect the ceiling and the water line above it.", "Repair the leak and check for water damage."),
    ("S002", "The kitchen tap has stopped working.", "plumbing", "Medium", "Inspect the tap, valve and water connection.", "Repair or replace the faulty tap component."),
    ("S003", "The toilet flush is continuously running.", "plumbing", "Medium", "Inspect the flush tank and inlet valve.", "Repair the flush mechanism and test it."),
    ("S004", "Water is overflowing from the rooftop tank.", "water supply", "High", "Inspect the tank level sensor and inlet control.", "Repair the control mechanism and prevent further overflow."),
    ("S005", "There is no water supply in my apartment.", "water supply", "High", "Check the building supply, pump and apartment connection.", "Restore the supply and confirm water reaches the apartment."),
    ("S006", "The bathroom drain is blocked.", "plumbing", "Medium", "Inspect and clear the bathroom drain.", "Remove the blockage and test drainage."),
    ("S007", "A pipe is leaking in the basement.", "plumbing", "High", "Isolate the affected pipe section and inspect it.", "Repair the pipe and check the surrounding area."),
    ("S008", "The water from the tap looks muddy.", "water supply", "High", "Inspect the supply line and collect a water sample for testing.", "Identify the contamination source and restore safe water."),
    ("S009", "The lift is stuck between floors.", "elevator", "Critical", "Contact authorised elevator maintenance and follow the emergency procedure.", "Safely assist trapped occupants and restore the lift after inspection."),
    ("S010", "The lift door does not close properly.", "elevator", "High", "Stop using the lift and request an authorised inspection.", "Repair the door mechanism and test the safety system."),
    ("S011", "The lift makes an unusual grinding noise.", "elevator", "High", "Restrict lift use and arrange a technical inspection.", "Identify and repair the mechanical fault."),
    ("S012", "The staircase light is not working.", "electrical", "Medium", "Have maintenance inspect the light and electrical connection.", "Replace or repair the faulty lighting safely."),
    ("S013", "There are sparks coming from a wall socket.", "electrical", "Critical", "Keep people away and contact a qualified electrician immediately.", "Isolate the unsafe circuit and repair it before reuse."),
    ("S014", "The corridor lights keep switching off.", "electrical", "Medium", "Inspect the lighting circuit, switches and sensors.", "Repair the fault and verify reliable lighting."),
    ("S015", "The power supply keeps going off in one block.", "electrical", "High", "Inspect the block distribution panel and supply connection.", "Identify the fault and restore stable power safely."),
    ("S016", "The generator is not starting during a power cut.", "electrical", "High", "Arrange an authorised generator inspection.", "Repair the generator and conduct a safe operational test."),
    ("S017", "Garbage has not been collected for two days.", "cleaning", "Medium", "Check the collection schedule and arrange pickup.", "Clear the accumulated garbage and resume scheduled collection."),
    ("S018", "The apartment corridor has not been cleaned.", "cleaning", "Low", "Assign housekeeping staff to inspect the corridor.", "Clean the corridor and record completion."),
    ("S019", "There is a foul smell near the garbage room.", "cleaning", "Medium", "Inspect waste storage and nearby drainage.", "Remove waste, clean the area and address the source of the smell."),
    ("S020", "Water is collecting near the building entrance.", "general maintenance", "High", "Inspect the area for drainage blockage or leakage.", "Clear the drainage issue and remove standing water."),
    ("S021", "The main entrance door lock is not working.", "security", "High", "Arrange an urgent inspection of the entrance lock.", "Repair the lock and verify secure access."),
    ("S022", "An unknown person is repeatedly entering the building.", "security", "High", "Notify building security and review entry records.", "Verify the incident and apply the building's access procedure."),
    ("S023", "The CCTV camera near the parking area is offline.", "security", "Medium", "Inspect the camera power and network connection.", "Restore the camera and verify recording."),
    ("S024", "A visitor entry was recorded against the wrong flat.", "security", "Low", "Review the visitor entry with authorised security staff.", "Correct the record with an audit note."),
    ("S025", "A fire alarm is sounding in the building.", "fire and safety", "Critical", "Follow the building emergency procedure and contact emergency services if needed.", "Verify the cause, protect occupants and restore the alarm only when safe."),
    ("S026", "The emergency exit is blocked by stored items.", "fire and safety", "High", "Keep the exit route clear and notify building management.", "Remove the obstruction and verify the exit is accessible."),
    ("S027", "The fire extinguisher inspection date has expired.", "fire and safety", "High", "Arrange inspection by an authorised fire-safety provider.", "Service or replace the extinguisher and update its inspection record."),
    ("S028", "The smoke detector keeps giving false alarms.", "fire and safety", "Medium", "Arrange inspection of the detector and its surroundings.", "Identify the cause and restore reliable detection."),
    ("S029", "The parking gate is not opening.", "general maintenance", "Medium", "Inspect the gate motor, sensor and access control.", "Repair the gate and test authorised entry."),
    ("S030", "Rainwater is entering through a window frame.", "general maintenance", "Medium", "Inspect the window seal and surrounding wall.", "Seal the opening and check for moisture damage."),
    ("S031", "The rooftop waterproofing is damaged.", "general maintenance", "High", "Inspect the roof surface and identify water entry points.", "Repair the waterproofing and test during suitable conditions."),
    ("S032", "The building intercom is not working.", "general maintenance", "Medium", "Inspect the intercom power and communication wiring.", "Repair the connection and test communication."),
    ("S033", "The swimming pool water looks cloudy.", "cleaning", "High", "Restrict pool use until water quality is checked.", "Test and treat the water according to pool-safety requirements."),
    ("S034", "The common washroom has no soap or handwash.", "cleaning", "Low", "Ask housekeeping to replenish washroom supplies.", "Restock supplies and add them to the regular checklist."),
    ("S035", "A ceiling fan in the common room is wobbling.", "electrical", "Medium", "Switch off the fan and arrange a qualified inspection.", "Secure or replace faulty components and test safely."),
    ("S036", "The basement has poor ventilation.", "general maintenance", "High", "Inspect ventilation equipment and airflow.", "Restore ventilation and verify adequate airflow."),
    ("S037", "A tree branch is hanging dangerously over the walkway.", "general maintenance", "High", "Restrict access to the affected area and arrange qualified removal.", "Remove the hazard safely and inspect nearby branches."),
    ("S038", "The rainwater drain is overflowing.", "water supply", "High", "Inspect the drain for blockage and check water flow.", "Clear the blockage and verify drainage."),
    ("S039", "The maintenance request has been marked complete, but the issue remains.", "general maintenance", "Medium", "Reopen the complaint and arrange a follow-up inspection.", "Resolve the original issue and obtain resident confirmation."),
    ("S040", "The same plumbing problem has occurred again after repair.", "plumbing", "High", "Review the previous repair and inspect the full affected section.", "Fix the underlying cause and verify the repair holds."),
]

print("Part 1 loaded:", len(SCENARIOS), "distinct master scenarios.")

print("Part 1 loaded:", len(SCENARIOS), "distinct master scenarios.")

print("Part 1 loaded:", len(SCENARIOS), "distinct master scenarios.")

KANNADA = [
    "ಬಾತ್‌ರೂಮ್ ಸೀಲಿಂಗ್‌ನಿಂದ ನೀರು ಸೋರಿಕೆಯಾಗುತ್ತಿದೆ.",
    "ಅಡುಗೆಮನೆಯ ನಲ್ಲಿ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ.",
    "ಟಾಯ್ಲೆಟ್ ಫ್ಲಷ್ ನಿರಂತರವಾಗಿ ನೀರು ಬಿಡುತ್ತಿದೆ.",
    "ಮೇಲ್ಛಾವಣಿಯ ನೀರಿನ ಟ್ಯಾಂಕ್‌ನಿಂದ ನೀರು ತುಂಬಿ ಹರಿಯುತ್ತಿದೆ.",
    "ನನ್ನ ಅಪಾರ್ಟ್‌ಮೆಂಟ್‌ಗೆ ನೀರು ಬರುತ್ತಿಲ್ಲ.",
    "ಬಾತ್‌ರೂಮ್‌ನ ಡ್ರೇನ್ ಮುಚ್ಚಿಹೋಗಿದೆ.",
    "ನೆಲಮಾಳಿಗೆಯ ಪೈಪ್‌ನಿಂದ ನೀರು ಸೋರಿಕೆಯಾಗುತ್ತಿದೆ.",
    "ನಲ್ಲಿ ನೀರು ಮಣ್ಣಿನಿಂದ ಕೂಡಿದಂತೆ ಕಾಣುತ್ತಿದೆ.",
    "ಲಿಫ್ಟ್ ಎರಡು ಮಹಡಿಗಳ ನಡುವೆ ಸಿಲುಕಿಕೊಂಡಿದೆ.",
    "ಲಿಫ್ಟ್ ಬಾಗಿಲು ಸರಿಯಾಗಿ ಮುಚ್ಚುತ್ತಿಲ್ಲ.",
    "ಲಿಫ್ಟ್‌ನಿಂದ ವಿಚಿತ್ರವಾದ ಗೀರುವ ಶಬ್ದ ಬರುತ್ತಿದೆ.",
    "ಮೆಟ್ಟಿಲಿನ ದೀಪ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ.",
    "ಗೋಡೆಯ ವಿದ್ಯುತ್ ಸಾಕೆಟ್‌ನಿಂದ ಕಿಡಿಗಳು ಬರುತ್ತಿವೆ.",
    "ಕಾರಿಡಾರ್ ದೀಪಗಳು ಪದೇ ಪದೇ ಆರಿಹೋಗುತ್ತಿವೆ.",
    "ಒಂದು ಬ್ಲಾಕ್‌ನಲ್ಲಿ ವಿದ್ಯುತ್ ಸರಬರಾಜು ಪದೇ ಪದೇ ಸ್ಥಗಿತಗೊಳ್ಳುತ್ತಿದೆ.",
    "ವಿದ್ಯುತ್ ಕಡಿತವಾದಾಗ ಜನರೇಟರ್ ಪ್ರಾರಂಭವಾಗುತ್ತಿಲ್ಲ.",
    "ಎರಡು ದಿನಗಳಿಂದ ಕಸ ಸಂಗ್ರಹಿಸಿಲ್ಲ.",
    "ಅಪಾರ್ಟ್‌ಮೆಂಟ್ ಕಾರಿಡಾರ್ ಸ್ವಚ್ಛಗೊಳಿಸಿಲ್ಲ.",
    "ಕಸದ ಕೋಣೆಯ ಬಳಿ ದುರ್ವಾಸನೆ ಬರುತ್ತಿದೆ.",
    "ಕಟ್ಟಡದ ಪ್ರವೇಶದ್ವಾರದ ಬಳಿ ನೀರು ನಿಂತಿದೆ.",
    "ಮುಖ್ಯ ಪ್ರವೇಶದ್ವಾರದ ಬೀಗ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ.",
    "ಅಪರಿಚಿತ ವ್ಯಕ್ತಿಯೊಬ್ಬರು ಪದೇ ಪದೇ ಕಟ್ಟಡದೊಳಗೆ ಬರುತ್ತಿದ್ದಾರೆ.",
    "ಪಾರ್ಕಿಂಗ್ ಪ್ರದೇಶದ CCTV ಕ್ಯಾಮೆರಾ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ.",
    "ಸಂದರ್ಶಕರ ಪ್ರವೇಶವನ್ನು ತಪ್ಪಾದ ಫ್ಲಾಟ್ ಸಂಖ್ಯೆಯೊಂದಿಗೆ ದಾಖಲಿಸಲಾಗಿದೆ.",
    "ಕಟ್ಟಡದಲ್ಲಿ ಅಗ್ನಿ ಎಚ್ಚರಿಕೆಯ ಸೈರನ್ ಮೊಳಗುತ್ತಿದೆ.",
    "ತುರ್ತು ನಿರ್ಗಮನ ದಾರಿಯಲ್ಲಿ ವಸ್ತುಗಳನ್ನು ಇಡಲಾಗಿದೆ.",
    "ಅಗ್ನಿಶಾಮಕ ಉಪಕರಣದ ತಪಾಸಣಾ ದಿನಾಂಕ ಮುಗಿದಿದೆ.",
    "ಹೊಗೆ ಪತ್ತೆಹಚ್ಚುವ ಸಾಧನ ಪದೇ ಪದೇ ತಪ್ಪು ಎಚ್ಚರಿಕೆ ನೀಡುತ್ತಿದೆ.",
    "ಪಾರ್ಕಿಂಗ್ ಗೇಟ್ ತೆರೆಯುತ್ತಿಲ್ಲ.",
    "ಕಿಟಕಿಯ ಚೌಕಟ್ಟಿನ ಮೂಲಕ ಮಳೆನೀರು ಒಳಬರುತ್ತಿದೆ.",
    "ಮೇಲ್ಛಾವಣಿಯ ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ ಹಾಳಾಗಿದೆ.",
    "ಕಟ್ಟಡದ ಇಂಟರ್‌ಕಾಂ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ.",
    "ಈಜುಕೊಳದ ನೀರು ಮಸುಕಾಗಿ ಕಾಣುತ್ತಿದೆ.",
    "ಸಾಮಾನ್ಯ ಶೌಚಾಲಯದಲ್ಲಿ ಸೋಪ್ ಅಥವಾ ಹ್ಯಾಂಡ್‌ವಾಶ್ ಇಲ್ಲ.",
    "ಸಾಮಾನ್ಯ ಕೊಠಡಿಯ ಸೀಲಿಂಗ್ ಫ್ಯಾನ್ ಅಲುಗಾಡುತ್ತಿದೆ.",
    "ನೆಲಮಾಳಿಗೆಯಲ್ಲಿ ಗಾಳಿಯ ಸಂಚಾರ ಸರಿಯಾಗಿಲ್ಲ.",
    "ನಡಿಗೆ ದಾರಿಯ ಮೇಲೆ ಮರದ ಕೊಂಬೆಯೊಂದು ಅಪಾಯಕಾರಿಯಾಗಿ ನೇತಾಡುತ್ತಿದೆ.",
    "ಮಳೆನೀರಿನ ಚರಂಡಿಯಿಂದ ನೀರು ತುಂಬಿ ಹರಿಯುತ್ತಿದೆ.",
    "ನಿರ್ವಹಣಾ ದೂರನ್ನು ಪರಿಹರಿಸಲಾಗಿದೆ ಎಂದು ಗುರುತಿಸಿದ್ದಾರೆ, ಆದರೆ ಸಮಸ್ಯೆ ಇನ್ನೂ ಇದೆ.",
    "ದುರಸ್ತಿ ಮಾಡಿದ ನಂತರವೂ ಅದೇ ಪ್ಲಂಬಿಂಗ್ ಸಮಸ್ಯೆ ಮತ್ತೆ ಕಾಣಿಸಿಕೊಂಡಿದೆ."
]

print("Kannada complaints loaded:", len(KANNADA))

HINDI = [
    "बाथरूम की छत से पानी टपक रहा है।",
    "रसोई का नल काम नहीं कर रहा है।",
    "टॉयलेट का फ्लश लगातार पानी बहा रहा है।",
    "छत की पानी की टंकी से पानी बाहर बह रहा है।",
    "मेरे अपार्टमेंट में पानी की आपूर्ति नहीं हो रही है।",
    "बाथरूम की नाली बंद हो गई है।",
    "बेसमेंट में पाइप से पानी लीक हो रहा है।",
    "नल का पानी गंदला दिखाई दे रहा है।",
    "लिफ्ट दो मंजिलों के बीच फंस गई है।",
    "लिफ्ट का दरवाजा ठीक से बंद नहीं हो रहा है।",
    "लिफ्ट से अजीब घिसने की आवाज आ रही है।",
    "सीढ़ियों की लाइट काम नहीं कर रही है।",
    "दीवार के बिजली सॉकेट से चिंगारियां निकल रही हैं।",
    "गलियारे की लाइट बार-बार बंद हो रही है।",
    "एक ब्लॉक में बिजली बार-बार जा रही है।",
    "बिजली जाने पर जनरेटर चालू नहीं हो रहा है।",
    "दो दिनों से कचरा नहीं उठाया गया है।",
    "अपार्टमेंट का गलियारा साफ नहीं किया गया है।",
    "कचरा घर के पास से बदबू आ रही है।",
    "इमारत के प्रवेश द्वार के पास पानी जमा हो रहा है।",
    "मुख्य प्रवेश द्वार का ताला काम नहीं कर रहा है।",
    "एक अनजान व्यक्ति बार-बार इमारत में प्रवेश कर रहा है।",
    "पार्किंग क्षेत्र का CCTV कैमरा बंद है।",
    "आगंतुक की एंट्री गलत फ्लैट नंबर पर दर्ज की गई है।",
    "इमारत में फायर अलार्म बज रहा है।",
    "आपातकालीन निकास का रास्ता सामान से बंद है।",
    "अग्निशामक यंत्र की जांच की तारीख समाप्त हो गई है।",
    "स्मोक डिटेक्टर बार-बार गलत अलार्म दे रहा है।",
    "पार्किंग गेट नहीं खुल रहा है।",
    "खिड़की के फ्रेम से बारिश का पानी अंदर आ रहा है।",
    "छत की वॉटरप्रूफिंग खराब हो गई है।",
    "इमारत का इंटरकॉम काम नहीं कर रहा है।",
    "स्विमिंग पूल का पानी धुंधला दिखाई दे रहा है।",
    "सामान्य शौचालय में साबुन या हैंडवॉश नहीं है।",
    "कॉमन रूम का पंखा हिल रहा है।",
    "बेसमेंट में हवा का उचित आवागमन नहीं हो रहा है।",
    "चलने के रास्ते के ऊपर पेड़ की एक डाल खतरनाक तरीके से लटक रही है।",
    "बारिश के पानी की नाली से पानी बाहर बह रहा है।",
    "मेंटेनेंस शिकायत को पूरा बताया गया है, लेकिन समस्या अभी भी है।",
    "मरम्मत के बाद भी वही प्लंबिंग समस्या दोबारा हो गई है।"
]

print("Hindi complaints loaded:", len(HINDI))

TAMIL = [
    "குளியலறையின் மேற்கூரையிலிருந்து தண்ணீர் கசிகிறது.",
    "சமையலறைக் குழாய் வேலை செய்யவில்லை.",
    "கழிப்பறை ஃப்ளஷ் தொடர்ந்து தண்ணீரை வெளியேற்றுகிறது.",
    "மேல்தள நீர்த்தொட்டியிலிருந்து தண்ணீர் வழிகிறது.",
    "எனது குடியிருப்பில் தண்ணீர் விநியோகம் இல்லை.",
    "குளியலறை வடிகால் அடைத்துவிட்டது.",
    "அடித்தளத்தில் உள்ள குழாயிலிருந்து தண்ணீர் கசிகிறது.",
    "குழாயிலிருந்து வரும் தண்ணீர் கலங்கலாக உள்ளது.",
    "மின்தூக்கி இரண்டு தளங்களுக்கு இடையில் சிக்கியுள்ளது.",
    "மின்தூக்கியின் கதவு சரியாக மூடவில்லை.",
    "மின்தூக்கியிலிருந்து விசித்திரமான உராய்வு சத்தம் வருகிறது.",
    "படிக்கட்டில் உள்ள விளக்கு வேலை செய்யவில்லை.",
    "சுவரிலுள்ள மின் இணைப்பிலிருந்து தீப்பொறிகள் வருகின்றன.",
    "நடைபாதை விளக்குகள் அடிக்கடி அணைந்து விடுகின்றன.",
    "ஒரு கட்டிடப் பகுதியில் மின்சாரம் அடிக்கடி துண்டிக்கப்படுகிறது.",
    "மின்தடை ஏற்படும் போது ஜெனரேட்டர் இயங்கவில்லை.",
    "இரண்டு நாட்களாக குப்பைகள் அகற்றப்படவில்லை.",
    "குடியிருப்பின் நடைபாதை சுத்தம் செய்யப்படவில்லை.",
    "குப்பை அறைக்கு அருகில் துர்நாற்றம் வீசுகிறது.",
    "கட்டிடத்தின் நுழைவாயில் அருகே தண்ணீர் தேங்கியுள்ளது.",
    "முக்கிய நுழைவாயிலின் பூட்டு வேலை செய்யவில்லை.",
    "தெரியாத ஒருவர் மீண்டும் மீண்டும் கட்டிடத்திற்குள் நுழைகிறார்.",
    "வாகன நிறுத்துமிடத்தின் CCTV கேமரா செயல்படவில்லை.",
    "விருந்தினர் வருகை தவறான வீட்டின் எண்ணில் பதிவு செய்யப்பட்டுள்ளது.",
    "கட்டிடத்தில் தீ எச்சரிக்கை ஒலி கேட்கிறது.",
    "அவசரகால வெளியேறும் பாதையில் பொருட்கள் வைக்கப்பட்டுள்ளன.",
    "தீயணைப்புக் கருவியின் ஆய்வு தேதி முடிந்துவிட்டது.",
    "புகை கண்டறியும் கருவி அடிக்கடி தவறான எச்சரிக்கை அளிக்கிறது.",
    "வாகன நிறுத்துமிடத்தின் நுழைவாயில் திறக்கவில்லை.",
    "ஜன்னல் சட்டத்தின் வழியாக மழைநீர் உள்ளே வருகிறது.",
    "மொட்டைமாடியின் நீர்ப்புகா பூச்சு சேதமடைந்துள்ளது.",
    "கட்டிடத்தின் இண்டர்காம் வேலை செய்யவில்லை.",
    "நீச்சல் குளத்தின் தண்ணீர் கலங்கலாக உள்ளது.",
    "பொதுக் கழிப்பறையில் சோப்பு அல்லது கை கழுவும் திரவம் இல்லை.",
    "பொது அறையின் மின்விசிறி ஆடுகிறது.",
    "அடித்தளத்தில் சரியான காற்றோட்டம் இல்லை.",
    "நடைபாதைக்கு மேலே மரக்கிளை ஆபத்தான முறையில் தொங்குகிறது.",
    "மழைநீர் வடிகாலில் இருந்து தண்ணீர் வெளியேறி வழிகிறது.",
    "பராமரிப்பு புகார் முடிக்கப்பட்டதாகக் குறிக்கப்பட்டுள்ளது, ஆனால் பிரச்சினை இன்னும் உள்ளது.",
    "பழுதுபார்த்த பிறகும் அதே குழாய் பிரச்சினை மீண்டும் ஏற்பட்டுள்ளது."
]

print("Tamil complaints loaded:", len(TAMIL))

TELUGU = [
    "బాత్రూమ్ పైకప్పు నుండి నీరు కారుతోంది.",
    "వంటగది కుళాయి పనిచేయడం లేదు.",
    "టాయిలెట్ ఫ్లష్ నిరంతరం నీటిని వదులుతోంది.",
    "పైకప్పుపై ఉన్న నీటి ట్యాంక్ నుండి నీరు పొంగిపోతోంది.",
    "నా అపార్ట్‌మెంట్‌కు నీటి సరఫరా లేదు.",
    "బాత్రూమ్ డ్రెయిన్ మూసుకుపోయింది.",
    "బేస్‌మెంట్‌లోని పైపు నుండి నీరు కారుతోంది.",
    "కుళాయి నీరు మురికిగా కనిపిస్తోంది.",
    "లిఫ్ట్ రెండు అంతస్తుల మధ్య చిక్కుకుపోయింది.",
    "లిఫ్ట్ తలుపు సరిగ్గా మూసుకోవడం లేదు.",
    "లిఫ్ట్ నుండి వింతగా రాపిడి శబ్దం వస్తోంది.",
    "మెట్ల దగ్గర లైట్ పనిచేయడం లేదు.",
    "గోడలోని విద్యుత్ సాకెట్ నుండి నిప్పురవ్వలు వస్తున్నాయి.",
    "కారిడార్ లైట్లు పదేపదే ఆరిపోతున్నాయి.",
    "ఒక బ్లాక్‌లో విద్యుత్ సరఫరా తరచుగా నిలిచిపోతోంది.",
    "విద్యుత్ పోయినప్పుడు జనరేటర్ ప్రారంభం కావడం లేదు.",
    "రెండు రోజులుగా చెత్తను సేకరించలేదు.",
    "అపార్ట్‌మెంట్ కారిడార్‌ను శుభ్రం చేయలేదు.",
    "చెత్త గది దగ్గర దుర్వాసన వస్తోంది.",
    "భవనం ప్రవేశద్వారం దగ్గర నీరు నిలిచిపోయింది.",
    "ప్రధాన ప్రవేశద్వారం తాళం పనిచేయడం లేదు.",
    "తెలియని వ్యక్తి పదేపదే భవనంలోకి వస్తున్నారు.",
    "పార్కింగ్ ప్రాంతంలోని CCTV కెమెరా పనిచేయడం లేదు.",
    "సందర్శకుడి ప్రవేశం తప్పు ఫ్లాట్ నంబర్‌తో నమోదు చేయబడింది.",
    "భవనంలో ఫైర్ అలారం మోగుతోంది.",
    "అత్యవసర నిష్క్రమణ మార్గంలో వస్తువులు అడ్డంగా ఉన్నాయి.",
    "అగ్నిమాపక పరికరం తనిఖీ గడువు ముగిసింది.",
    "స్మోక్ డిటెక్టర్ పదేపదే తప్పుడు అలారం ఇస్తోంది.",
    "పార్కింగ్ గేట్ తెరుచుకోవడం లేదు.",
    "కిటికీ ఫ్రేమ్ ద్వారా వర్షపు నీరు లోపలికి వస్తోంది.",
    "పైకప్పు వాటర్‌ప్రూఫింగ్ దెబ్బతింది.",
    "భవనంలోని ఇంటర్‌కామ్ పనిచేయడం లేదు.",
    "ఈత కొలను నీరు మసకగా కనిపిస్తోంది.",
    "సాధారణ మరుగుదొడ్డిలో సబ్బు లేదా హ్యాండ్‌వాష్ లేదు.",
    "సాధారణ గదిలోని ఫ్యాన్ ఊగుతోంది.",
    "బేస్‌మెంట్‌లో సరైన గాలి ప్రసరణ లేదు.",
    "నడిచే దారి పైన చెట్టు కొమ్మ ప్రమాదకరంగా వేలాడుతోంది.",
    "వర్షపు నీటి కాలువ నుండి నీరు పొంగిపోతోంది.",
    "నిర్వహణ ఫిర్యాదును పరిష్కరించినట్లు గుర్తించారు, కానీ సమస్య ఇంకా ఉంది.",
    "మరమ్మతు చేసిన తర్వాత కూడా అదే ప్లంబింగ్ సమస్య మళ్లీ వచ్చింది."
]

print("Telugu complaints loaded:", len(TELUGU))

import json
from collections import Counter

LANGUAGES = {
    "English": [item[1] for item in SCENARIOS],
    "Kannada": KANNADA,
    "Hindi": HINDI,
    "Tamil": TAMIL,
    "Telugu": TELUGU
}

records = []

for language, complaints in LANGUAGES.items():

    if len(complaints) != 40:
        raise ValueError(
            f"{language} has {len(complaints)} complaints instead of 40."
        )

    for scenario, complaint in zip(SCENARIOS, complaints):

        scenario_id, english_complaint, category, urgency, action, resolution = scenario

        prompt = (
            "You are SmartBuild AI, a building maintenance complaint "
            "understanding assistant.\n"
            f"Reported language: {language}\n"
            f"Scenario ID: {scenario_id}\n"
            f"Resident complaint: {complaint}\n"
            "Understand the complaint and return the correct structured "
            "maintenance classification."
        )

        completion = {
            "scenario_reference": scenario_id,
            "category": category,
            "urgency": urgency,
            "recommended_action": action,
            "expected_resolution": resolution,
            "language_detected": language,
            "data_source": "synthetic"
        }

        records.append({
            "prompt": prompt,
            "completion": json.dumps(
                completion,
                ensure_ascii=False
            )
        })


# Validate the complete dataset

if len(records) != 200:
    raise ValueError(f"Expected 200 records, got {len(records)}.")

language_counts = Counter(
    json.loads(row["completion"])["language_detected"]
    for row in records
)

if any(language_counts[language] != 40 for language in LANGUAGES):
    raise ValueError("Language distribution validation failed.")

if len(set(row["prompt"] for row in records)) != 200:
    raise ValueError("Duplicate prompts detected.")

# Save CSV

with open(OUTPUT_FILE, "w", newline="", encoding="utf-8-sig") as file:
    writer = csv.DictWriter(
        file,
        fieldnames=["prompt", "completion"]
    )
    writer.writeheader()
    writer.writerows(records)

print("\n================================")
print("SMARTBUILD AI V3 DATASET CREATED")
print("================================")
print("Total records:", len(records))

for language, count in language_counts.items():
    print(f"{language}: {count}")

print("Unique prompts:", len(set(row["prompt"] for row in records)))
print("Output file:", os.path.abspath(OUTPUT_FILE))
print("Status: VALIDATION PASSED")
print("================================")
print("Native-language review is required before model training.")