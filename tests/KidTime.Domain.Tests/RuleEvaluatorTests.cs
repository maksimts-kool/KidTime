using KidTime.Domain.Rules;

namespace KidTime.Domain.Tests;

public sealed class RuleEvaluatorTests
{
    private static readonly DateTimeOffset MondayNoonUtc = new(2026, 8, 24, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Device_is_blocked_when_daily_limit_is_exhausted()
    {
        var rule = NewDeviceRule(dailyLimitSeconds: 3600);

        var result = RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 3600);

        Assert.False(result.IsAllowed);
        Assert.Equal(BlockReason.DailyLimitReached, result.Reason);
        Assert.NotNull(result.AvailableAtUtc);
    }

    [Fact]
    public void Active_time_below_daily_limit_is_allowed()
    {
        var result = RuleEvaluator.EvaluateDevice(NewDeviceRule(3600), MondayNoonUtc, 3599);

        Assert.True(result.IsAllowed);
    }

    [Fact]
    public void Manual_block_takes_precedence()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            ManuallyBlocked = true
        };

        var result = RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 0);

        Assert.Equal(BlockReason.ManualBlock, result.Reason);
    }

    [Fact]
    public void Expired_temporary_manual_block_is_ignored()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            ManuallyBlocked = true,
            ManualBlockUntilUtc = MondayNoonUtc.AddMinutes(-1)
        };

        Assert.True(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 0).IsAllowed);
    }

    [Fact]
    public void Weekly_schedule_blocks_outside_window()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            Schedule = Schedule((DayOfWeek.Monday, "15:00", "21:00"))
        };

        var result = RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 0);

        Assert.Equal(BlockReason.OutsideAllowedSchedule, result.Reason);
    }

    [Fact]
    public void Weekly_schedule_allows_inside_window()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            Schedule = Schedule((DayOfWeek.Monday, "11:00", "13:00"))
        };

        Assert.True(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 0).IsAllowed);
    }

    [Fact]
    public void Schedule_window_can_cross_midnight()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            Schedule = Schedule((DayOfWeek.Monday, "22:00", "02:00"))
        };
        var tuesdayAtOne = new DateTimeOffset(2026, 8, 25, 1, 0, 0, TimeSpan.Zero);

        Assert.True(RuleEvaluator.EvaluateDevice(rule, tuesdayAtOne, 0).IsAllowed);
    }

    [Fact]
    public void Multiple_schedule_windows_on_the_same_day_are_allowed()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            Schedule = Schedule(
                (DayOfWeek.Monday, "12:00", "15:00"),
                (DayOfWeek.Monday, "18:00", "20:00"))
        };

        Assert.True(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 0).IsAllowed);
        Assert.False(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc.AddHours(4), 0).IsAllowed);
        Assert.True(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc.AddHours(6), 0).IsAllowed);
        Assert.Null(ScheduleValidator.Validate(rule.Schedule));
    }

    [Fact]
    public void Overlapping_schedule_windows_are_rejected()
    {
        var schedule = Schedule(
            (DayOfWeek.Monday, "12:00", "15:00"),
            (DayOfWeek.Monday, "14:30", "18:00"));

        Assert.NotNull(ScheduleValidator.Validate(schedule));
    }

    [Fact]
    public void Overnight_window_cannot_overlap_the_following_day()
    {
        var schedule = Schedule(
            (DayOfWeek.Monday, "22:00", "02:00"),
            (DayOfWeek.Tuesday, "01:00", "03:00"));

        Assert.NotNull(ScheduleValidator.Validate(schedule));
    }

    [Fact]
    public void Adjacent_schedule_windows_do_not_overlap()
    {
        var schedule = Schedule(
            (DayOfWeek.Monday, "12:00", "15:00"),
            (DayOfWeek.Monday, "15:00", "18:00"));

        Assert.Null(ScheduleValidator.Validate(schedule));
    }

    [Fact]
    public void Application_rule_combines_block_limit_and_schedule()
    {
        var rule = new ApplicationRuleSnapshot
        {
            IdentityKey = "roblox",
            DisplayName = "Roblox",
            DailyLimitSeconds = 120,
            Schedule = Schedule((DayOfWeek.Monday, "11:00", "21:00"))
        };

        var result = RuleEvaluator.EvaluateApplication(rule, MondayNoonUtc, "UTC", 120);

        Assert.Equal(BlockReason.DailyLimitReached, result.Reason);
    }

    [Fact]
    public void Local_date_uses_device_timezone()
    {
        var utc = new DateTimeOffset(2026, 8, 24, 22, 30, 0, TimeSpan.Zero);

        var date = RuleEvaluator.GetLocalDate(utc, "FLE Standard Time");

        Assert.Equal(new DateOnly(2026, 8, 25), date);
    }

    [Fact]
    public void Current_schedule_allowance_reports_when_access_ends()
    {
        var schedule = Schedule((DayOfWeek.Monday, "11:00", "13:00"));

        var result = RuleEvaluator.FindCurrentAllowanceEndUtc(schedule, MondayNoonUtc, "UTC");

        Assert.Equal(new DateTimeOffset(2026, 8, 24, 13, 0, 0, TimeSpan.Zero), result);
    }

    [Fact]
    public void Next_schedule_allowance_is_a_stable_minute_boundary()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            Schedule = Schedule((DayOfWeek.Monday, "13:00", "14:00"))
        };
        var firstEvaluation = MondayNoonUtc.AddSeconds(17);
        var secondEvaluation = MondayNoonUtc.AddSeconds(18);

        var first = RuleEvaluator.EvaluateDevice(rule, firstEvaluation, 0);
        var second = RuleEvaluator.EvaluateDevice(rule, secondEvaluation, 0);

        var expected = new DateTimeOffset(2026, 8, 24, 13, 0, 0, TimeSpan.Zero);
        Assert.Equal(expected, first.AvailableAtUtc);
        Assert.Equal(expected, second.AvailableAtUtc);
    }

    [Fact]
    public void Schedule_status_reports_current_and_next_allowance_separately()
    {
        var schedule = Schedule((DayOfWeek.Monday, "13:00", "14:00"));

        Assert.False(RuleEvaluator.IsWithinSchedule(schedule, MondayNoonUtc, "UTC"));
        Assert.Equal(
            new DateTimeOffset(2026, 8, 24, 13, 0, 0, TimeSpan.Zero),
            RuleEvaluator.FindNextAllowanceStartUtc(schedule, MondayNoonUtc, "UTC"));
        Assert.True(RuleEvaluator.IsWithinSchedule(schedule, MondayNoonUtc.AddHours(1), "UTC"));
        Assert.Equal(
            new DateTimeOffset(2026, 8, 24, 13, 0, 0, TimeSpan.Zero),
            RuleEvaluator.FindCurrentAllowanceStartUtc(schedule, MondayNoonUtc.AddHours(1), "UTC"));
    }

    [Fact]
    public void Overnight_allowance_reports_the_next_day_end()
    {
        var schedule = Schedule((DayOfWeek.Monday, "22:00", "02:00"));
        var tuesdayAtOne = new DateTimeOffset(2026, 8, 25, 1, 0, 0, TimeSpan.Zero);

        var result = RuleEvaluator.FindCurrentAllowanceEndUtc(schedule, tuesdayAtOne, "UTC");

        Assert.Equal(new DateTimeOffset(2026, 8, 25, 2, 0, 0, TimeSpan.Zero), result);
    }

    [Fact]
    public void Granted_extra_time_raises_the_daily_limit_for_that_day()
    {
        var rule = NewDeviceRule(dailyLimitSeconds: 3600);
        var extended = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            DailyLimitSeconds = 3600,
            Bonus = new TimeBonus(DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime), 1800)
        };

        Assert.False(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 3600).IsAllowed);
        Assert.True(RuleEvaluator.EvaluateDevice(extended, MondayNoonUtc, 3600).IsAllowed);
        Assert.False(RuleEvaluator.EvaluateDevice(extended, MondayNoonUtc, 5400).IsAllowed);
    }

    [Fact]
    public void Extra_time_granted_for_another_day_is_ignored()
    {
        // The grant carries the device-local date it was made for, so it stops applying by
        // itself at midnight - nothing has to be sent to take it away.
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            DailyLimitSeconds = 3600,
            Bonus = new TimeBonus(DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime).AddDays(-1), 1800)
        };

        Assert.False(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 3600).IsAllowed);
    }

    [Fact]
    public void Minutes_alone_do_not_lift_a_manual_block_or_a_schedule()
    {
        // Minutes are added to a daily limit; they say nothing about a block. Only the window a
        // grant opens - and only while it is running - holds those two off.
        var blocked = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            ManuallyBlocked = true,
            DailyLimitSeconds = 3600,
            Bonus = new TimeBonus(DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime), 3600)
        };
        var outsideSchedule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            DailyLimitSeconds = 3600,
            Schedule = Schedule((DayOfWeek.Monday, "18:00", "20:00")),
            Bonus = new TimeBonus(DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime), 3600)
        };

        Assert.Equal(BlockReason.ManualBlock, RuleEvaluator.EvaluateDevice(blocked, MondayNoonUtc, 0).Reason);
        Assert.Equal(
            BlockReason.OutsideAllowedSchedule,
            RuleEvaluator.EvaluateDevice(outsideSchedule, MondayNoonUtc, 0).Reason);
    }

    [Fact]
    public void Extra_time_granted_during_a_block_runs_from_the_moment_it_was_granted()
    {
        // A block has no seconds left in it to add to, so a grant given during one is wall-clock
        // time starting at the parent's decision - and it ends by itself, with nothing sent to
        // take it back.
        var grantedAt = MondayNoonUtc;
        var blocked = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            ManuallyBlocked = true,
            Bonus = new TimeBonus(
                DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime), 20 * 60, grantedAt.AddMinutes(20))
        };
        var outsideSchedule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            Schedule = Schedule((DayOfWeek.Monday, "18:00", "20:00")),
            Bonus = new TimeBonus(
                DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime), 20 * 60, grantedAt.AddMinutes(20))
        };

        Assert.True(RuleEvaluator.EvaluateDevice(blocked, grantedAt.AddMinutes(19), 0).IsAllowed);
        Assert.True(RuleEvaluator.EvaluateDevice(outsideSchedule, grantedAt.AddMinutes(19), 0).IsAllowed);
        Assert.Equal(
            BlockReason.ManualBlock,
            RuleEvaluator.EvaluateDevice(blocked, grantedAt.AddMinutes(21), 0).Reason);
        Assert.Equal(
            BlockReason.OutsideAllowedSchedule,
            RuleEvaluator.EvaluateDevice(outsideSchedule, grantedAt.AddMinutes(21), 0).Reason);
    }

    [Fact]
    public void A_block_lifted_for_an_application_says_nothing_about_the_others()
    {
        var granted = new ApplicationRuleSnapshot
        {
            IdentityKey = "roblox",
            DisplayName = "Roblox",
            ManuallyBlocked = true,
            Bonus = new TimeBonus(
                DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime), 15 * 60, MondayNoonUtc.AddMinutes(15))
        };
        var untouched = new ApplicationRuleSnapshot
        {
            IdentityKey = "steam",
            DisplayName = "Steam",
            ManuallyBlocked = true
        };

        Assert.True(RuleEvaluator.EvaluateApplication(granted, MondayNoonUtc, "UTC", 0).IsAllowed);
        Assert.False(RuleEvaluator.EvaluateApplication(untouched, MondayNoonUtc, "UTC", 0).IsAllowed);
    }

    [Fact]
    public void A_lifted_block_does_not_hand_over_a_spent_daily_limit()
    {
        // The same grant raised the limit by its own minutes; it does not make the rest of the
        // day free as well.
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            ManuallyBlocked = true,
            DailyLimitSeconds = 3600,
            Bonus = new TimeBonus(
                DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime), 20 * 60, MondayNoonUtc.AddMinutes(20))
        };

        Assert.True(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 3600).IsAllowed);
        Assert.Equal(
            BlockReason.DailyLimitReached,
            RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 4800).Reason);
    }

    [Fact]
    public void Granted_extra_time_raises_an_application_limit_too()
    {
        var rule = new ApplicationRuleSnapshot
        {
            IdentityKey = "app",
            DisplayName = "Roblox",
            DailyLimitSeconds = 1800,
            Bonus = new TimeBonus(DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime), 900)
        };

        Assert.True(RuleEvaluator.EvaluateApplication(rule, MondayNoonUtc, "UTC", 1800).IsAllowed);
        Assert.False(RuleEvaluator.EvaluateApplication(rule, MondayNoonUtc, "UTC", 2700).IsAllowed);
    }

    [Fact]
    public void An_unlimited_allowance_is_not_changed_by_a_grant()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            Bonus = new TimeBonus(DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime), 1800)
        };

        Assert.Null(RuleEvaluator.EffectiveDailyLimitSeconds(
            rule.DailyLimitSeconds, rule.Schedule, rule.Bonus, DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime)));
        Assert.True(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 100_000).IsAllowed);
    }

    [Fact]
    public void The_allowance_period_changes_when_a_new_schedule_window_opens()
    {
        // A refusal is scoped to the stretch of screen time it was given in, so two windows on the
        // same day must not share a key - otherwise a "no" at 14:00 would still stand at 18:00.
        var schedule = Schedule(
            (DayOfWeek.Monday, "08:00", "15:00"),
            (DayOfWeek.Monday, "18:00", "22:00"));
        var afternoon = RuleEvaluator.GetAllowancePeriodKey(schedule, MondayNoonUtc, "UTC");
        var stillAfternoon = RuleEvaluator.GetAllowancePeriodKey(schedule, MondayNoonUtc.AddHours(2), "UTC");
        var evening = RuleEvaluator.GetAllowancePeriodKey(schedule, MondayNoonUtc.AddHours(7), "UTC");

        Assert.Equal(afternoon, stillAfternoon);
        Assert.NotEqual(afternoon, evening);
    }

    [Fact]
    public void Without_a_schedule_the_allowance_period_is_the_local_day()
    {
        // Nothing reopens, so a refusal lasts until the day turns over - which is the next time
        // the child has any screen time at all.
        var schedule = new WeeklySchedule();
        var noon = RuleEvaluator.GetAllowancePeriodKey(schedule, MondayNoonUtc, "UTC");
        var later = RuleEvaluator.GetAllowancePeriodKey(schedule, MondayNoonUtc.AddHours(6), "UTC");
        var tomorrow = RuleEvaluator.GetAllowancePeriodKey(schedule, MondayNoonUtc.AddDays(1), "UTC");

        Assert.Equal(noon, later);
        Assert.NotEqual(noon, tomorrow);
    }

    [Fact]
    public void Closing_schedule_window_is_pending_a_minute_before_it_closes()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            Schedule = Schedule((DayOfWeek.Monday, "11:00", "22:00"))
        };

        var pending = RuleEvaluator.FindPendingDeviceRestriction(
            rule, MondayNoonUtc.AddHours(9).AddMinutes(59), 0, countingActiveTime: true, AllowanceEnd(rule, MondayNoonUtc.AddHours(9).AddMinutes(59)));

        Assert.NotNull(pending);
        Assert.Equal(60, pending.Seconds);
        Assert.Equal(BlockReason.OutsideAllowedSchedule, pending.Decision.Reason);
    }

    [Fact]
    public void The_soonest_restriction_is_the_pending_one()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            DailyLimitSeconds = 7200,
            Schedule = Schedule((DayOfWeek.Monday, "11:00", "22:00"))
        };

        // An hour of the limit is left, and the window closes in a minute.
        var pending = RuleEvaluator.FindPendingDeviceRestriction(
            rule, MondayNoonUtc.AddHours(9).AddMinutes(59), 3600, countingActiveTime: true, AllowanceEnd(rule, MondayNoonUtc.AddHours(9).AddMinutes(59)));

        Assert.NotNull(pending);
        Assert.Equal(60, pending.Seconds);
        Assert.Equal(BlockReason.OutsideAllowedSchedule, pending.Decision.Reason);
    }

    [Fact]
    public void A_daily_limit_is_a_deadline_only_while_it_is_being_spent()
    {
        var rule = NewDeviceRule(dailyLimitSeconds: 3600);

        var spending = RuleEvaluator.FindPendingDeviceRestriction(
            rule, MondayNoonUtc, 3570, countingActiveTime: true, AllowanceEnd(rule, MondayNoonUtc));
        var idle = RuleEvaluator.FindPendingDeviceRestriction(
            rule, MondayNoonUtc, 3570, countingActiveTime: false, AllowanceEnd(rule, MondayNoonUtc));

        Assert.NotNull(spending);
        Assert.Equal(30, spending.Seconds);
        Assert.Equal(BlockReason.DailyLimitReached, spending.Decision.Reason);
        Assert.Null(idle);
    }

    [Fact]
    public void A_window_a_grant_opened_over_a_block_is_pending_when_it_runs_out()
    {
        var rule = new DeviceRuleSnapshot
        {
            TimeZoneId = "UTC",
            ManuallyBlocked = true,
            Bonus = new TimeBonus(DateOnly.FromDateTime(MondayNoonUtc.UtcDateTime), 1200, MondayNoonUtc.AddSeconds(45))
        };

        var pending = RuleEvaluator.FindPendingDeviceRestriction(
            rule, MondayNoonUtc, 0, countingActiveTime: true, AllowanceEnd(rule, MondayNoonUtc));

        Assert.NotNull(pending);
        Assert.Equal(45, pending.Seconds);
        Assert.Equal(BlockReason.ManualBlock, pending.Decision.Reason);
    }

    [Fact]
    public void A_pc_that_is_already_blocked_has_no_seconds_left()
    {
        var pending = RuleEvaluator.FindPendingDeviceRestriction(
            NewDeviceRule(dailyLimitSeconds: 3600), MondayNoonUtc, 3600, countingActiveTime: true, null);

        Assert.NotNull(pending);
        Assert.Equal(0, pending.Seconds);
        Assert.Equal(BlockReason.DailyLimitReached, pending.Decision.Reason);
    }

    [Fact]
    public void An_unrestricted_pc_has_nothing_pending()
    {
        Assert.Null(RuleEvaluator.FindPendingDeviceRestriction(
            NewDeviceRule(), MondayNoonUtc, 3600, countingActiveTime: true, null));
    }

    [Fact]
    public void A_special_period_replaces_the_weekly_schedule_on_its_dates_only()
    {
        // School week: mornings only. Holiday week from Monday 24 August: 12-15 and 18-22 daily.
        var schedule = Holiday(Schedule((DayOfWeek.Monday, "08:00", "10:00")),
            new DateOnly(2026, 8, 24), new DateOnly(2026, 8, 30),
            EveryDay(("12:00", "15:00"), ("18:00", "22:00")));
        var rule = new DeviceRuleSnapshot { TimeZoneId = "UTC", Schedule = schedule };

        Assert.True(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 0).IsAllowed);
        Assert.False(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc.AddHours(-3), 0).IsAllowed);
        Assert.True(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc.AddDays(6).AddHours(9), 0).IsAllowed);

        // The Monday after the holiday is back on the school week.
        var nextMonday = MondayNoonUtc.AddDays(7);
        Assert.False(RuleEvaluator.EvaluateDevice(rule, nextMonday, 0).IsAllowed);
        Assert.True(RuleEvaluator.EvaluateDevice(rule, nextMonday.AddHours(-3), 0).IsAllowed);
    }

    [Fact]
    public void A_special_period_replaces_the_daily_limit_on_its_dates_only()
    {
        var schedule = Holiday(new WeeklySchedule(),
            new DateOnly(2026, 8, 24), new DateOnly(2026, 8, 24), [], dailyLimitSeconds: 4 * 3600);
        var rule = new DeviceRuleSnapshot { TimeZoneId = "UTC", DailyLimitSeconds = 3600, Schedule = schedule };

        Assert.True(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 2 * 3600).IsAllowed);
        Assert.False(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 4 * 3600).IsAllowed);
        Assert.False(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc.AddDays(1), 2 * 3600).IsAllowed);
        Assert.Equal(4 * 3600 + 600, RuleEvaluator.EffectiveDailyLimitSeconds(
            rule.DailyLimitSeconds, rule.Schedule, new TimeBonus(new DateOnly(2026, 8, 24), 600), new DateOnly(2026, 8, 24)));
    }

    [Fact]
    public void A_special_period_with_no_limit_lifts_the_regular_one()
    {
        var schedule = Holiday(new WeeklySchedule(),
            new DateOnly(2026, 8, 24), new DateOnly(2026, 8, 24), [], dailyLimitSeconds: null);
        var rule = new DeviceRuleSnapshot { TimeZoneId = "UTC", DailyLimitSeconds = 3600, Schedule = schedule };

        Assert.True(RuleEvaluator.EvaluateDevice(rule, MondayNoonUtc, 10 * 3600).IsAllowed);
    }

    [Fact]
    public void An_overnight_window_belongs_to_the_schedule_of_the_evening_it_started()
    {
        // Regular week: 20:00-02:00 every night. Holiday on Monday 24 only: 12:00-15:00.
        var schedule = Holiday(new WeeklySchedule { Days = EveryDay(("20:00", "02:00")) },
            new DateOnly(2026, 8, 24), new DateOnly(2026, 8, 24), EveryDay(("12:00", "15:00")));
        var rule = new DeviceRuleSnapshot { TimeZoneId = "UTC", Schedule = schedule };
        var mondayMidnight = new DateTimeOffset(2026, 8, 24, 0, 0, 0, TimeSpan.Zero);

        // Sunday's late window still runs into the first morning of the holiday...
        Assert.True(RuleEvaluator.EvaluateDevice(rule, mondayMidnight.AddHours(1), 0).IsAllowed);
        // ...but Monday evening is the holiday's, which has no late window to carry into Tuesday.
        Assert.False(RuleEvaluator.EvaluateDevice(rule, mondayMidnight.AddHours(21), 0).IsAllowed);
        Assert.False(RuleEvaluator.EvaluateDevice(rule, mondayMidnight.AddHours(25), 0).IsAllowed);
        Assert.True(RuleEvaluator.EvaluateDevice(rule, mondayMidnight.AddHours(44), 0).IsAllowed);
    }

    [Fact]
    public void The_allowance_ends_where_a_special_period_begins()
    {
        // No regular schedule, so Sunday is open all day; the holiday from Monday opens at noon.
        var schedule = Holiday(new WeeklySchedule(),
            new DateOnly(2026, 8, 24), new DateOnly(2026, 8, 30), EveryDay(("12:00", "15:00")));
        var sundayEvening = new DateTimeOffset(2026, 8, 23, 23, 0, 0, TimeSpan.Zero);

        Assert.Equal(
            new DateTimeOffset(2026, 8, 24, 0, 0, 0, TimeSpan.Zero),
            RuleEvaluator.FindCurrentAllowanceEndUtc(schedule, sundayEvening, "UTC"));
        Assert.Equal(
            new DateTimeOffset(2026, 8, 24, 12, 0, 0, TimeSpan.Zero),
            RuleEvaluator.FindNextAllowanceStartUtc(schedule, sundayEvening.AddHours(2), "UTC"));
    }

    [Fact]
    public void Special_periods_may_not_overlap_or_run_backwards()
    {
        var holiday = new ScheduleOverride
        {
            Name = "Holiday", StartDate = new DateOnly(2026, 12, 24), EndDate = new DateOnly(2027, 1, 6)
        };

        Assert.Null(ScheduleValidator.ValidateOverride(holiday, []));
        Assert.NotNull(ScheduleValidator.ValidateOverride(
            new ScheduleOverride { Name = "Trip", StartDate = new DateOnly(2027, 1, 6), EndDate = new DateOnly(2027, 1, 9) },
            [holiday]));
        Assert.Null(ScheduleValidator.ValidateOverride(
            new ScheduleOverride { Name = "Trip", StartDate = new DateOnly(2027, 1, 7), EndDate = new DateOnly(2027, 1, 9) },
            [holiday]));
        Assert.NotNull(ScheduleValidator.ValidateOverride(
            new ScheduleOverride { Name = "Backwards", StartDate = new DateOnly(2027, 1, 9), EndDate = new DateOnly(2027, 1, 7) },
            []));
    }

    [Fact]
    public void Day_overview_lists_todays_windows_by_start_in_the_device_clock()
    {
        // 12:00 UTC is 15:00 in Moscow, still Monday there.
        var schedule = Schedule(
            (DayOfWeek.Monday, "18:00", "21:30"),
            (DayOfWeek.Monday, "08:00", "09:15"),
            (DayOfWeek.Tuesday, "10:00", "11:00"));

        var overview = RuleEvaluator.GetDayScheduleOverview(schedule, MondayNoonUtc, "Russian Standard Time");

        Assert.True(overview.ConfiguredToday);
        Assert.Equal(15 * 60, overview.NowMinuteOfDay);
        Assert.Equal(["08:00–09:15", "18:00–21:30"], overview.TodayWindows);
        Assert.Null(overview.SpecialPeriodName);
        Assert.Null(overview.SpecialPeriodEndDate);
    }

    [Fact]
    public void Day_overview_reads_the_active_special_period_instead_of_the_week()
    {
        var holiday = Holiday(
            Schedule((DayOfWeek.Monday, "08:00", "09:00")),
            new DateOnly(2026, 8, 20),
            new DateOnly(2026, 8, 30),
            EveryDay(("18:00", "22:00"), ("12:00", "15:00")));

        var overview = RuleEvaluator.GetDayScheduleOverview(holiday, MondayNoonUtc, "UTC");

        Assert.True(overview.ConfiguredToday);
        Assert.Equal(12 * 60, overview.NowMinuteOfDay);
        Assert.Equal(["12:00–15:00", "18:00–22:00"], overview.TodayWindows);
        Assert.Equal("Holiday", overview.SpecialPeriodName);
        Assert.Equal(new DateOnly(2026, 8, 30), overview.SpecialPeriodEndDate);
    }

    [Fact]
    public void Day_overview_of_a_period_with_no_days_is_open_all_day()
    {
        var holiday = Holiday(
            Schedule((DayOfWeek.Monday, "08:00", "09:00")),
            new DateOnly(2026, 8, 24),
            new DateOnly(2026, 8, 26),
            []);

        var overview = RuleEvaluator.GetDayScheduleOverview(holiday, MondayNoonUtc, "UTC");

        Assert.False(overview.ConfiguredToday);
        Assert.Empty(overview.TodayWindows);
        Assert.Equal("Holiday", overview.SpecialPeriodName);
    }

    [Fact]
    public void Day_overview_ignores_a_period_that_has_not_started()
    {
        var upcoming = Holiday(
            Schedule((DayOfWeek.Monday, "08:00", "09:00")),
            new DateOnly(2026, 8, 25),
            new DateOnly(2026, 8, 30),
            EveryDay(("18:00", "22:00")));

        var overview = RuleEvaluator.GetDayScheduleOverview(upcoming, MondayNoonUtc, "UTC");

        Assert.True(overview.ConfiguredToday);
        Assert.Equal(["08:00–09:00"], overview.TodayWindows);
        Assert.Null(overview.SpecialPeriodName);
        Assert.Null(overview.SpecialPeriodEndDate);
    }

    private static WeeklySchedule Holiday(
        WeeklySchedule regular,
        DateOnly start,
        DateOnly end,
        List<DaySchedule> days,
        int? dailyLimitSeconds = null) => new()
    {
        Days = regular.Days,
        Overrides = [new ScheduleOverride
        {
            Name = "Holiday", StartDate = start, EndDate = end, Days = days, DailyLimitSeconds = dailyLimitSeconds
        }]
    };

    private static List<DaySchedule> EveryDay(params (string Start, string End)[] windows) =>
        Enum.GetValues<DayOfWeek>().Select(day => new DaySchedule
        {
            Day = day,
            Windows = windows.Select(window => new TimeWindow(TimeOnly.Parse(window.Start), TimeOnly.Parse(window.End))).ToList()
        }).ToList();

    /// <summary>The expensive scan the caller owns; see FindPendingDeviceRestriction.</summary>
    private static DateTimeOffset? AllowanceEnd(DeviceRuleSnapshot rule, DateTimeOffset utcNow) =>
        RuleEvaluator.FindCurrentAllowanceEndUtc(rule.Schedule, utcNow, rule.TimeZoneId);

    private static DeviceRuleSnapshot NewDeviceRule(int? dailyLimitSeconds = null) => new()
    {
        TimeZoneId = "UTC",
        DailyLimitSeconds = dailyLimitSeconds
    };

    private static WeeklySchedule Schedule(params (DayOfWeek Day, string Start, string End)[] windows) => new()
    {
        Days = windows.GroupBy(window => window.Day).Select(group => new DaySchedule
        {
            Day = group.Key,
            Windows = group.Select(window => new TimeWindow(
                TimeOnly.Parse(window.Start),
                TimeOnly.Parse(window.End))).ToList()
        }).ToList()
    };
}
