let dismissedOnboarding = false;

export function markOnboardingDismissed(): void {
  dismissedOnboarding = true;
}

export function hasDismissedOnboarding(): boolean {
  return dismissedOnboarding;
}
