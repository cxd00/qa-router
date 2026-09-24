// Add/remove entries here to change the login form. Each entry becomes one input.
export interface LoginField {
  id: string;
  label: string;
  type: "text" | "number";
  required: boolean;
}

export const LOGIN_FIELDS: LoginField[] = [
  { id: "participantId", label: "Participant ID", type: "text", required: true },
  { id: "scenarioNumber", label: "Scenario Number", type: "number", required: true },
];
