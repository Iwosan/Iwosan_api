/** Mirrors `TrainingTrack` in the `training-certification` Soroban contract. */
export enum TrainingTrack {
  EQUIPMENT_SALES = 'equipment_sales',
  DRUG_SALES = 'drug_sales',
  FIRST_AID = 'first_aid',
}

export interface TrainingLesson {
  title: string;
  points: string[];
}

export interface TrainingQuestion {
  id: string;
  question: string;
  options: string[];
  /** Index of the correct option. Never returned by public endpoints. */
  answer: number;
  /** Shown after an attempt to explain the right answer. */
  explanation: string;
}

export interface TrainingCourse {
  id: string;
  track: TrainingTrack;
  title: string;
  summary: string;
  durationMinutes: number;
  /** Minimum score out of 100 needed to pass. */
  passScore: number;
  /** How long a certificate from this course stays valid. */
  validityDays: number;
  lessons: TrainingLesson[];
  quiz: TrainingQuestion[];
}

/**
 * Built-in starter courses. Content follows widely used first-aid and
 * dispensing guidance but must be reviewed by qualified clinicians and
 * pharmacists before publication (Iwosan_api#51). Trainer-authored courses
 * replace this list later (Iwosan_api#53).
 */
export const TRAINING_COURSES: TrainingCourse[] = [
  {
    id: 'selling-medical-equipment',
    track: TrainingTrack.EQUIPMENT_SALES,
    title: 'Selling and renting medical equipment safely',
    summary:
      'Check that devices are genuine and safe, show buyers how to use them, and keep rental equipment clean and working.',
    durationMinutes: 25,
    passScore: 70,
    validityDays: 730,
    lessons: [
      {
        title: 'Know what you are selling',
        points: [
          'Only sell devices that are registered with the regulator (NAFDAC in Nigeria) and come with the manufacturer’s instructions.',
          'Record the serial number of every device you sell or rent out.',
          'Never sell a used or refurbished device as new. Say clearly that it is used, and how old it is.',
        ],
      },
      {
        title: 'Safe use and handover',
        points: [
          'Show the buyer how to switch the device on and off, clean it and spot faults before you hand it over.',
          'Oxygen concentrators and cylinders: keep them away from open flames, cooking fires and cigarettes, and never use oil or grease on the fittings.',
          'Electrical devices: check the plug, cable and voltage before handover; do not sell devices with damaged cables.',
        ],
      },
      {
        title: 'Rentals',
        points: [
          'Clean and disinfect equipment between renters following the manufacturer’s instructions.',
          'Inspect and test the device when it comes back and before it goes out again; record the condition.',
          'Take faulty devices out of service until they are repaired, and tell renters about any recall.',
        ],
      },
    ],
    quiz: [
      {
        id: 'eq-1',
        question:
          'A customer wants to buy a refurbished blood pressure monitor. What should you do?',
        options: [
          'Sell it as new to get a better price',
          'Tell the customer it is refurbished and sell it only if it works correctly',
          'Refuse to sell any refurbished device',
        ],
        answer: 1,
        explanation:
          'Be honest that it is used or refurbished, and only sell it if it works correctly.',
      },
      {
        id: 'eq-2',
        question: 'Where is it unsafe to place an oxygen concentrator?',
        options: ['Near a cooking fire', 'In a well-ventilated bedroom', 'On a firm, flat surface'],
        answer: 0,
        explanation: 'Oxygen makes fires burn much faster; keep it away from flames and smoking.',
      },
      {
        id: 'eq-3',
        question: 'A rented wheelchair has just been returned. What comes first?',
        options: [
          'Rent it out again immediately',
          'Clean, disinfect and inspect it before the next renter',
          'Store it without checking',
        ],
        answer: 1,
        explanation: 'Clean, disinfect and inspect every item between renters.',
      },
      {
        id: 'eq-4',
        question: 'Why record the serial number of each device you sell?',
        options: [
          'So you can trace the device if there is a fault or a recall',
          'It is not needed',
          'To increase the price',
        ],
        answer: 0,
        explanation:
          'Serial numbers let you find buyers quickly when a device is faulty or recalled.',
      },
    ],
  },
  {
    id: 'selling-drugs-safely',
    track: TrainingTrack.DRUG_SALES,
    title: 'Selling orthodox and native drugs safely',
    summary:
      'Spot fake or expired medicines, store them correctly, respect prescription rules, and advise customers on safe use.',
    durationMinutes: 30,
    passScore: 75,
    validityDays: 365,
    lessons: [
      {
        title: 'Genuine and in date',
        points: [
          'Only stock products with a valid NAFDAC registration number, bought from licensed suppliers.',
          'Check the expiry date, batch number and packaging. Do not sell products that are expired, damaged, re-labelled or have spelling mistakes on the pack.',
          'Use the Iwosan batch check (scan the QR code) to confirm a batch is registered and not recalled.',
        ],
      },
      {
        title: 'Storage',
        points: [
          'Keep medicines away from direct sunlight, heat and damp, at the temperature on the pack.',
          'Store medicines that need refrigeration, such as insulin and some vaccines, in a working fridge (2–8 °C), never in the freezer.',
          'Keep stock on a first-expiry, first-out basis.',
        ],
      },
      {
        title: 'Prescriptions and advice',
        points: [
          'Prescription-only medicines, including antibiotics, must not be sold without a valid prescription.',
          'Tell the customer the dose, how often, for how long, and what to avoid (for example alcohol).',
          'Ask about pregnancy, other medicines and allergies, and refer to a pharmacist or doctor when unsure.',
        ],
      },
      {
        title: 'Native (traditional) medicines',
        points: [
          'Only sell registered native products, labelled with ingredients, dose and expiry.',
          'Never claim a product cures serious diseases such as diabetes, HIV or cancer, and never advise anyone to stop their prescribed treatment.',
          'Prepare and package products hygienically.',
        ],
      },
      {
        title: 'Side effects',
        points: [
          'If a customer reports a bad reaction, advise them to stop the product and see a health worker.',
          'Report suspected side effects and fake products to NAFDAC (pharmacovigilance).',
        ],
      },
    ],
    quiz: [
      {
        id: 'dr-1',
        question:
          'A customer asks for amoxicillin (an antibiotic) without a prescription. What do you do?',
        options: [
          'Sell a full pack',
          'Sell a few tablets only',
          'Explain that it needs a prescription and refer them to a health worker',
        ],
        answer: 2,
        explanation:
          'Antibiotics are prescription-only. Selling them without a prescription drives resistance.',
      },
      {
        id: 'dr-2',
        question: 'Where should insulin be stored before it is sold?',
        options: ['In the freezer', 'In a fridge at 2–8 °C', 'On a sunny shelf'],
        answer: 1,
        explanation: 'Insulin must be refrigerated at 2–8 °C and never frozen.',
      },
      {
        id: 'dr-3',
        question: 'Which pack should you NOT sell?',
        options: [
          'A pack with a valid NAFDAC number and expiry date',
          'A pack whose label is misspelt and has no batch number',
          'A pack bought from a licensed supplier',
        ],
        answer: 1,
        explanation: 'Misspelt labels and missing batch numbers are signs of a fake product.',
      },
      {
        id: 'dr-4',
        question:
          'A customer wants to stop their diabetes drugs and use a herbal mix instead. What should you say?',
        options: [
          'Agree, herbs are natural',
          'Do not stop prescribed treatment; speak to their doctor first',
          'Sell them both and say nothing',
        ],
        answer: 1,
        explanation:
          'Never advise stopping prescribed treatment. Refer the customer to their doctor.',
      },
      {
        id: 'dr-5',
        question: 'A customer reports a rash after taking a drug you sold. What do you do?',
        options: [
          'Advise them to stop it, see a health worker, and report it to NAFDAC',
          'Tell them to take a double dose',
          'Ignore it',
        ],
        answer: 0,
        explanation: 'Stop the product, get medical advice, and report the reaction.',
      },
    ],
  },
  {
    id: 'first-aid-common-emergencies',
    track: TrainingTrack.FIRST_AID,
    title: 'First aid for common diseases and emergencies',
    summary:
      'What to do first for bleeding, burns, choking, dehydration from diarrhoea or cholera, malaria fever, seizures, snakebite and asthma attacks.',
    durationMinutes: 45,
    passScore: 80,
    validityDays: 730,
    lessons: [
      {
        title: 'Before you help',
        points: [
          'Make sure the scene is safe for you and the casualty.',
          'For any serious emergency, call for help early: 112 is the national emergency number in Nigeria.',
          'Wear gloves or use a plastic bag over your hands when touching blood, if you can.',
        ],
      },
      {
        title: 'Severe bleeding',
        points: [
          'Press firmly on the wound with a clean cloth or pad and keep pressing.',
          'If blood soaks through, add more cloth on top; do not remove the first pad.',
          'Keep the person lying down and warm, and get them to a health facility.',
        ],
      },
      {
        title: 'Burns',
        points: [
          'Cool the burn under cool running water for 20 minutes.',
          'Remove rings, watches and clothing near the burn unless they are stuck to the skin.',
          'Cover loosely with clean cling film or a clean, non-fluffy cloth.',
          'Do not put butter, oil, toothpaste, raw egg or herbs on a burn, and do not burst blisters.',
          'Seek care for large burns, burns on the face, hands or genitals, and burns in children.',
        ],
      },
      {
        title: 'Choking (adult or child over one year)',
        points: [
          'If the person can cough, encourage them to keep coughing.',
          'If they cannot cough, speak or breathe: give up to 5 firm back blows between the shoulder blades.',
          'If that fails, give up to 5 abdominal thrusts; repeat back blows and thrusts and call 112.',
          'If they become unresponsive, start CPR.',
        ],
      },
      {
        title: 'Diarrhoea and cholera: dehydration',
        points: [
          'Give oral rehydration solution (ORS) in frequent small sips, and keep breastfeeding babies.',
          'If ORS is not available: 1 litre of clean water, 6 level teaspoons of sugar and half a level teaspoon of salt.',
          'Go to a health facility at once for blood in the stool, a very sleepy or floppy person, inability to drink, sunken eyes or no urine. Cholera can kill within hours.',
        ],
      },
      {
        title: 'Fever and malaria',
        points: [
          'In a malaria area, a person with fever should be tested (a rapid test) within 24 hours. Do not guess or use leftover drugs.',
          'Danger signs, such as convulsions, very sleepy or confused, unable to drink, repeated vomiting or difficulty breathing, mean go to hospital immediately.',
          'Keep the person cool with lukewarm sponging and give fluids.',
        ],
      },
      {
        title: 'Seizures (fits)',
        points: [
          'Move hard or sharp objects away and cushion the head. Do not hold the person down.',
          'Never put anything in their mouth.',
          'Time the seizure. If it lasts more than 5 minutes, or the person is injured, pregnant or does not wake up, call 112.',
          'Afterwards, put them on their side (recovery position) and stay with them.',
        ],
      },
      {
        title: 'Snakebite',
        points: [
          'Keep the person calm and still, and keep the bitten limb still.',
          'Remove rings and tight items near the bite.',
          'Do not cut the wound, suck out venom, tie a tight tourniquet, or apply herbs or black stone.',
          'Take them to a hospital that has antivenom as fast as possible.',
        ],
      },
      {
        title: 'Asthma attack',
        points: [
          'Help the person sit upright and stay calm.',
          'Help them use their reliever inhaler (usually blue): one puff every 30 to 60 seconds, up to 10 puffs.',
          'If they do not improve, or are too breathless to speak, call 112.',
        ],
      },
    ],
    quiz: [
      {
        id: 'fa-1',
        question: 'What is the first thing to do for a burn?',
        options: [
          'Apply butter or toothpaste',
          'Cool it under cool running water for 20 minutes',
          'Burst the blisters',
        ],
        answer: 1,
        explanation: 'Cool running water for 20 minutes. Never use butter, oil or toothpaste.',
      },
      {
        id: 'fa-2',
        question: 'A wound is bleeding heavily and the cloth is soaked. What do you do?',
        options: [
          'Remove the cloth and look at the wound',
          'Add more cloth on top and keep pressing firmly',
          'Stop pressing',
        ],
        answer: 1,
        explanation:
          'Add more cloth on top and keep firm pressure. Removing the first pad restarts bleeding.',
      },
      {
        id: 'fa-3',
        question: 'Homemade oral rehydration solution is made with 1 litre of clean water plus:',
        options: [
          '6 level teaspoons of sugar and half a level teaspoon of salt',
          '1 cup of salt',
          'A bottle of soft drink',
        ],
        answer: 0,
        explanation: 'Six level teaspoons of sugar and half a level teaspoon of salt per litre.',
      },
      {
        id: 'fa-4',
        question: 'Someone is having a seizure. What must you NOT do?',
        options: ['Cushion their head', 'Put something in their mouth', 'Time how long it lasts'],
        answer: 1,
        explanation: 'Never put anything in the mouth. Protect the head and time the seizure.',
      },
      {
        id: 'fa-5',
        question: 'A child with fever starts having convulsions. What do you do?',
        options: [
          'Give leftover malaria tablets and wait',
          'Take the child to hospital immediately',
          'Wait until tomorrow',
        ],
        answer: 1,
        explanation: 'Convulsions with fever are a danger sign; go to hospital immediately.',
      },
      {
        id: 'fa-6',
        question: 'What is the right first aid for a snakebite?',
        options: [
          'Cut the wound and suck out the venom',
          'Keep the person and the limb still and go to a hospital with antivenom',
          'Tie a tight tourniquet and apply herbs',
        ],
        answer: 1,
        explanation:
          'Keep still and get to antivenom fast. Cutting, sucking and tourniquets cause harm.',
      },
      {
        id: 'fa-7',
        question: 'An adult is choking and cannot cough or speak. What do you do first?',
        options: [
          'Give up to 5 firm back blows',
          'Give them water to drink',
          'Wait for it to pass',
        ],
        answer: 0,
        explanation: 'Up to 5 back blows, then up to 5 abdominal thrusts, and call 112.',
      },
    ],
  },
];
