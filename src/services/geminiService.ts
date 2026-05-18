import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export interface ProcessingResult {
  elements: string;
  title?: string;
}

export interface ProcessingOptions {
  useProcessedText?: boolean;
  textFormat?: string;
  extractionMode?: 'standard' | 'flowchart';
}

const FLOWCHART_PROMPT_INSTRUCTIONS = `Analyze this document (which is a flowchart or process map) and convert its logic into a YAML structure compatible with the Drupal Webform module. 

Guidelines:
1. INTERPRET THE PROCESS:
   - Each step or process block in the flowchart should be converted to a form element (textfield, textarea, or markup if it's informational).
   - Decision diamonds (Yes/No branches) MUST be converted into conditional logic using the Drupal Webform '#states' property or branched into different wizard pages.
2. STRUCTURE: 
   - Use '#type': wizard_page to represent sequential steps or different stages in the flowchart.
   - If a step branches based on a decision, place the branched fields on a subsequent page or handle them with '#states' visibility.
3. ELEMENTS:
   - If a block asks for input (e.g., "Enter Date"), use the appropriate field type (e.g., '#type': date).
   - If a block is just information/instruction, use '#type': markup.
4. CONDITIONAL LOGIC (#states):
   - Example: If a decision diamond asks "Is the user eligible?", create a checkbox or radios, and make the next set of fields dependent on that value.
5. FOLLOW ALL STANDARD RULES:
   - Use snake_case keys.
   - Use BLOCK STYLE YAML only.
   - Wrap titles and strings in double quotes.
   - Do NOT wrap '#type' values in quotes.
6. Try to identify a suggested title for the flowchart process.
7. Format the output as JSON with two keys: "title" (string) and "elements" (the YAML string).
`;

const PROMPT_INSTRUCTIONS = `Analyze this document (form) and convert it into a YAML structure compatible with the Drupal Webform module. 

Guidelines:
1. Identify all fields (text, numbers, checkboxes, radios, select lists, etc.).
2. For each field, create a unique key (snake_case).
3. Use standard Drupal Webform properties:
   - '#type': textfield, textarea, email, tel, number, checkbox, radios, select, etc.
   - '#title': The human-readable label.
   - '#required': true if the field label has an asterisk (*) or explicitly mentions "required".
    - '#options': FOR SELECT/RADIOS/CHECKBOXES, USE STRICT YAML BLOCK STYLE (key: value on new lines). DO NOT use flow style (curly braces {} or square brackets []).
4. MULTIPAGE FORMS: If the form appears to have multiple pages or logical sections, use '#type': wizard_page for the containers. Each wizard_page MUST include:
   - '#prev_button_label': "Previous"
   - '#next_button_label': "Next"
   - CRITICAL: If wizard pages are used, ALL form elements (fields, fieldsets, text blocks) MUST be placed INSIDE the appropriate wizard_page. There should be no top-level elements outside of a wizard_page if any wizard pages are present.
5. FIELDSETS & GROUPING: Identify logical groups of fields and wrap them in a fieldset.
   - Use '#type': fieldset.
   - Format (BLOCK STYLE ONLY):
     [group_name]_fieldset:
       '#type': fieldset
       '#title': "[Human Readable Title]"
   - Prefer fieldsets over 'details' elements.
   - AVOID nested fieldsets (keep the structure flat within each page or at the root).
6. TEXT BLOCKS: 
   - By default, use '#type': markup for non-input text elements (instructions, descriptions, etc.). Use the '#markup' property for the content.
   - Example:
     my_text_block:
       '#type': markup
       '#markup': "<p>Text content here...</p>"
   - IF explicitly requested in the instructions, use '#type': processed_text with '#text' and '#format' properties instead.
7. CONDITIONAL LOGIC (#states): Look for visual cues like arrows or lines connecting fields which might indicate a dependency (e.g., "If yes, then fill this"). Use Drupal Webform '#states' property.
   - Format (STRICT BLOCK STYLE ONLY):
     '#states':
       visible:
         ':input[name=\"trigger_field_key\"]':
           value: \"yes\" (CRITICAL: Use the machine-readable KEY of the trigger option, NOT the label. For checkboxes, use 'checked: true').
8. ENSURE THE 'elements' STRING IS VALID YAML. Use indentation (2 spaces) and STRICTLY avoid any JSON-style formatting (specifically, DO NOT use curly braces {} or square brackets [] for any property, option, or list). Every single property and nested level must start on a new line with proper indentation (BLOCK STYLE ONLY).
9. ESCAPING & NORMALIZATION: 
   - Normalize "smart quotes" (’, ”, “) to standard straight quotes (', ").
   - For string values (especially '#title', '#options', '#text', and '#markup'), wrap the value in double quotes.
   - CRITICAL: '#type' values (e.g., textfield, fieldset, wizard_page, textarea, markup, processed_text) MUST NOT be wrapped in quotes.
   - Escape any internal double quotes with a backslash (e.g., "#title": "Select \"Your\" Option").
   - This ensures the YAML is safe for Drupal import even with special characters.
10. Try to identify a suggested title for the form overall.
11. Format the output as JSON with two keys: "title" (string) and "elements" (the YAML string).
12. Output ONLY the raw JSON. No markdown code blocks.

Example structure for 'elements' YAML string:
page_1:
  '#type': wizard_page
  '#title': "First Page"
  '#next_button_label': "Next"
  some_fieldset:
    '#type': fieldset
    '#title': "Group 1"
    first_field:
      '#type': textfield
      '#title': "First Name"

Example structure:
{
  "title": "Contact Us",
  "elements": "page_1:\n  '#type': wizard_page\n  '#title': \"Step 1\"\n  '#prev_button_label': \"Previous\"\n  '#next_button_label': \"Next\"\n  intro_text:\n    '#type': markup\n    '#markup': \"<p>Please fill out the form below carefully.</p>\"\n  personal_info_fieldset:\n    '#type': fieldset\n    '#title': \"Personal Information\"\n    first_name:\n      '#type': textfield\n      '#title': \"First Name\"\n      '#required': true\n    show_more_details:\n      '#type': checkbox\n      '#title': \"Show more?\"\n    extra_details:\n      '#type': textarea\n      '#title': \"Extra Details\"\n      '#states':\n        visible:\n          ':input[name=\"show_more_details\"]':\n            checked: true"
}
`;

function parseGeminiResponse(text: string): ProcessingResult {
  try {
    // Basic cleaning in case of markdown blocks
    const cleaned = text.replace(/```json/g, '').replace(/```/g, '').trim();
    return JSON.parse(cleaned) as ProcessingResult;
  } catch (e) {
    // Fallback if parsing fails
    return { elements: text, title: "Scanned Form" };
  }
}

export async function processFormImage(base64Data: string, mimeType: string = "image/jpeg", options?: ProcessingOptions): Promise<ProcessingResult> {
  const basePrompt = options?.extractionMode === 'flowchart' ? FLOWCHART_PROMPT_INSTRUCTIONS : PROMPT_INSTRUCTIONS;
  let customInstructions = "";
  if (options?.useProcessedText) {
    customInstructions = `\n\nSPECIAL INSTRUCTION: For all text blocks, use '#type': processed_text. Set '#format': "${options.textFormat || 'basic_html'}". Use '#text' instead of '#markup'.`;
  }

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          parts: [
            { text: basePrompt + customInstructions },
            {
              inlineData: {
                mimeType: mimeType,
                data: base64Data.split(',')[1] || base64Data
              }
            }
          ]
        }
      ]
    });

    return parseGeminiResponse(response.text);
  } catch (error) {
    console.error("Gemini Image processing Error:", error);
    throw error;
  }
}

export async function processFormText(contentText: string, options?: ProcessingOptions): Promise<ProcessingResult> {
  const basePrompt = options?.extractionMode === 'flowchart' ? FLOWCHART_PROMPT_INSTRUCTIONS : PROMPT_INSTRUCTIONS;
  let customInstructions = "";
  if (options?.useProcessedText) {
    customInstructions = `\n\nSPECIAL INSTRUCTION: For all text blocks, use '#type': processed_text. Set '#format': "${options.textFormat || 'basic_html'}". Use '#text' instead of '#markup'.`;
  }

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          parts: [
            { text: basePrompt + customInstructions + "\n\nTEXT CONTENT FROM DOCUMENT:\n" + contentText }
          ]
        }
      ]
    });

    return parseGeminiResponse(response.text);
  } catch (error) {
    console.error("Gemini Text processing Error:", error);
    throw error;
  }
}
