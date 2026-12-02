import { ShowIfCondition } from "@/types/configurator/showIfConditionSchema";

export function evaluateShowIf(
  conditions: ShowIfCondition[] | undefined,
  values: Record<string, any>
): boolean {
  if (!conditions || conditions.length === 0) return true;

  return conditions.every((cond) => {
    const targetValue = values[cond.field];
    const { condition = "exists", value } = cond;

    switch (condition) {
      case ">":
        return Number(targetValue) > Number(value);
      case "<":
        return Number(targetValue) < Number(value);
      case "=":
        return targetValue === value;
      case "!=":
        return targetValue !== value;
      case "in":
        return Array.isArray(value) ? value.includes(targetValue) : false;
      case "notIn":
        return Array.isArray(value) ? !value.includes(targetValue) : true;
      case "exists":
        return targetValue !== undefined && targetValue !== null && targetValue !== "";
      default:
        console.warn(`Unknown condition "${condition}" in showIf`);
        return false;
    }
  });
}
