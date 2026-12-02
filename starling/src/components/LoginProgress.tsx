interface LoginStep {
  number: number;
  text: string;
  active?: boolean;
}

export function LoginProgress({ steps }: { steps: LoginStep[] }) {
  const activeStepIndex = steps.findIndex((step) => step.active);

  return (
    <div className="space-y-3 w-full">
      {steps.map((step, index) => {
        const isCompleted = index < activeStepIndex;

        return (
          <div key={step.number} className="flex items-center">
            <div
              className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center font-semibold text-sm ${step.active
                ? "bg-blue-600 text-white"
                : isCompleted
                  ? "bg-green-500 text-white"
                  : "bg-neutral-200 text-neutral-600"
                }`}
            >
              {step.active ? (
                <svg
                  className="w-4 h-4 animate-spin"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  ></circle>
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  ></path>
                </svg>
              ) : isCompleted ? (
                <svg
                  className="w-4 h-4"
                  fill="currentColor"
                  viewBox="0 0 20 20"
                >
                  <path
                    fillRule="evenodd"
                    d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                    clipRule="evenodd"
                  />
                </svg>
              ) : (
                step.number
              )}
            </div>
            <span
              className={`ml-3 text-sm font-medium ${step.active
                ? "text-blue-600"
                : isCompleted
                  ? "text-green-600"
                  : "text-neutral-600"
                }`}
            >
              {step.text}
            </span>
          </div>
        );
      })}
    </div>
  );
}
