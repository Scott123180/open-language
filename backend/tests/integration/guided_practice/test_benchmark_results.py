"""012 T148: what the guided benchmarks share: groups that add up, and versions that never mix."""

from dataclasses import dataclass

from tests.integration.guided_practice import benchmark_results as shared


@dataclass(frozen=True)
class Row:
    text: str


def test_groups_add_up_over_runs_and_a_repeated_group_replaces_itself(tmp_path):
    path = tmp_path / "deep" / "results.json"

    shared.ResultsFile(path, "prompt 1", Row).add(0, [Row("a")])
    shared.ResultsFile(path, "prompt 1", Row).add(1, [Row("b"), Row("c")])
    added = shared.ResultsFile(path, "prompt 1", Row).add(0, [Row("again")])

    assert added == [Row("again"), Row("b"), Row("c")]


def test_ten_groups_stay_in_their_order(tmp_path):
    results = shared.ResultsFile(tmp_path / "results.json", "prompt 1", Row)
    for group in range(11):
        rows = results.add(group, [Row(str(group))])

    assert [row.text for row in rows] == [str(group) for group in range(11)]


def test_results_of_another_version_are_never_mixed_in(tmp_path):
    path = tmp_path / "results.json"
    shared.ResultsFile(path, "prompt 1", Row).add(0, [Row("a")] * 3)

    assert shared.ResultsFile(path, "prompt 2", Row).add(1, [Row("b")]) == [Row("b")]
    assert len(shared.ResultsFile(path, "prompt 1", Row).add(1, [Row("c")])) == 4


def test_a_version_changes_with_the_code_that_it_names(tmp_path):
    source = tmp_path / "rules.py"
    source.write_text("a = 1")
    before = shared.digest_of([source])
    source.write_text("a = 2")

    assert before != shared.digest_of([source])


def test_the_90th_percentile_is_a_time_that_was_measured():
    assert shared.percentile_90([5, 1, 2, 3, 4, 6, 7, 8, 9, 10]) == 9
