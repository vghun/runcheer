import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { checkCoachFeedback, COACH_FEEDBACK_TASK } from '../coach-feedback';

/** Defined at the top level (index.ts imports this file), as the task manager requires. iOS decides when it runs. */
TaskManager.defineTask(COACH_FEEDBACK_TASK, async () => {
  try {
    await checkCoachFeedback();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});
