package com.lessonbox.app;

import java.util.ArrayDeque;
import java.util.Map;
import java.util.function.Consumer;

/**
 * Asks Android for one set of permissions at a time. Android drops a second
 * question while the first is on screen, and check-in needs two at once: the
 * camera and the location. No Android classes, so it has a plain unit test.
 */
class PermissionQueue {

    private static class Question {

        final String[] permissions;
        final Consumer<Map<String, Boolean>> answer;

        Question(String[] permissions, Consumer<Map<String, Boolean>> answer) {
            this.permissions = permissions;
            this.answer = answer;
        }
    }

    private final ArrayDeque<Question> waiting = new ArrayDeque<>();
    private final Consumer<String[]> launch;

    PermissionQueue(Consumer<String[]> launch) {
        this.launch = launch;
    }

    void ask(String[] permissions, Consumer<Map<String, Boolean>> answer) {
        waiting.add(new Question(permissions, answer));
        if (waiting.size() == 1) launch.accept(permissions);
    }

    /** Android's answer to the question on screen; then asks the next one. */
    void answered(Map<String, Boolean> granted) {
        Question question = waiting.poll();
        if (question == null) return;
        Question next = waiting.peek();
        question.answer.accept(granted);
        if (next != null) launch.accept(next.permissions);
    }
}
