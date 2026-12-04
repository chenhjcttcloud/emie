package com.emie.designpm.points.service;

import java.util.Map;

/** Monthly inputs needed to prepare an archive. The reporting domain supplies these values. */
public interface MonthlyPointArchiveSource {
    MonthData archiveData(String month);

    record MonthData(boolean supplyShortage, Map<String, Integer> earned, Map<String, Integer> targets) {}
}
