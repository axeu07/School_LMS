package com.lessonbox.app;

import static org.junit.Assert.assertEquals;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.junit.Test;

public class PermissionQueueTest {

    private final List<String> log = new ArrayList<>();
    private final PermissionQueue queue = new PermissionQueue((permissions) -> log.add("ask " + permissions[0]));

    private void ask(String name) {
        queue.ask(new String[] { name }, (granted) -> log.add(name + " " + granted.get(name)));
    }

    private static Map<String, Boolean> answer(String name, boolean granted) {
        return Collections.singletonMap(name, granted);
    }

    @Test
    public void twoQuestionsAtOnceAreAskedInTurnAndAnsweredOnce() {
        ask("camera");
        ask("location");
        assertEquals(List.of("ask camera"), log);
        queue.answered(answer("camera", true));
        queue.answered(answer("location", false));
        queue.answered(answer("location", true));
        assertEquals(List.of("ask camera", "camera true", "ask location", "location false"), log);
    }

    @Test
    public void aQuestionAskedFromAnAnswerIsAskedOnce() {
        queue.ask(new String[] { "camera" }, (granted) -> ask("location"));
        queue.answered(answer("camera", true));
        assertEquals(List.of("ask camera", "ask location"), log);
        queue.answered(answer("location", true));
        ask("camera");
        assertEquals(List.of("ask camera", "ask location", "location true", "ask camera"), log);
    }
}
