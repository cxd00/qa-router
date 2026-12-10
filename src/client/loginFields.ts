// Add/remove entries here to change the login form. Each entry becomes one input.
export interface LoginField {
  id: string;
  label: string;
  type: "text" | "number";
  required: boolean;
  // Optional: restricts what the browser accepts (regex for the whole value) and the message shown otherwise.
  pattern?: string;
  patternMessage?: string;
}

export const LOGIN_FIELDS: LoginField[] = [
  {
    id: "participantId",
    label: "Participant ID",
    type: "text",
    required: true,
    pattern: "[0-9]+",
    patternMessage: "Participant ID must be numbers only.",
  },
  { id: "scenarioNumber", label: "Scenario Number", type: "number", required: true },
];
