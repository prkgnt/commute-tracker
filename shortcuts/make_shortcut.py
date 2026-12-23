"""아이폰 단축어 원본을 만든다.

    python3 shortcuts/make_shortcut.py /tmp/commute.shortcut
    shortcuts sign --mode anyone --input /tmp/commute.shortcut --output shortcuts/commute.shortcut

--mode people-who-know-me로 서명하면 내 Apple 계정 정보가 파일에 들어가니 커밋하지 않는다.
"""

import plistlib
import sys
import uuid

FOLDER = "commute"
STATUS_FILE = f"{FOLDER}/status.txt"
MENU = [
    ("출근", "clock_in"),
    ("퇴근", "clock_out"),
    ("점심 시작", "lunch"),
    ("저녁 시작", "dinner"),
    ("외출 시작", "outing"),
    ("복귀", "break_end"),
]


def new_id():
    return str(uuid.uuid4()).upper()


def output(name, action_id):
    return {"OutputName": name, "OutputUUID": action_id, "Type": "ActionOutput"}


def variable(name):
    return {"Type": "Variable", "VariableName": name}


def attachment(value):
    return {"Value": value, "WFSerializationType": "WFTextTokenAttachment"}


def text(*parts):
    """문자열과 변수를 이어 붙인 텍스트. 변수 자리는 U+FFFC로 표시한다."""
    string, attachments = "", {}
    for part in parts:
        if isinstance(part, str):
            string += part
        else:
            attachments[f"{{{len(string)}, 1}}"] = part
            string += "\ufffc"
    return {
        "Value": {"string": string, "attachmentsByRange": attachments},
        "WFSerializationType": "WFTextTokenString",
    }


def action(name, **parameters):
    return {
        "WFWorkflowActionIdentifier": f"is.workflow.actions.{name}",
        "WFWorkflowActionParameters": parameters,
    }


def save(content, path, overwrite):
    return action(
        "documentpicker.save",
        WFInput=attachment(content),
        WFAskWhereToSave=False,
        WFSaveFileOverwrite=overwrite,
        WFFileDestinationPath=path,
    )


def date_format(action_id, date, pattern):
    return action(
        "format.date",
        UUID=action_id,
        WFDateFormatStyle="Custom",
        WFDateFormat=pattern,
        WFDate=text(date),
    )


def build():
    group, menu_id, date_id, stamp_id = new_id(), new_id(), new_id(), new_id()
    file_id, status_id, time_id, note_id = new_id(), new_id(), new_id(), new_id()
    date = output("Date", date_id)
    stamp = output("Formatted Date", stamp_id)
    time = output("Formatted Date", time_id)
    chosen = output("Menu Result", menu_id)
    label = variable("동작")

    actions = [
        action(
            "documentpicker.open",
            UUID=file_id,
            WFShowFilePicker=False,
            WFFileErrorIfNotFound=False,
            WFGetFilePath=STATUS_FILE,
        ),
        action("detect.text", UUID=status_id, WFInput=attachment(output("File", file_id))),
        action(
            "choosefrommenu",
            GroupingIdentifier=group,
            WFControlFlowMode=0,
            WFMenuPrompt=text(output("Text", status_id)),
            WFMenuItems=[title for title, _ in MENU],
        ),
    ]
    for title, code in MENU:
        label_id = new_id()
        actions += [
            action(
                "choosefrommenu",
                GroupingIdentifier=group,
                WFControlFlowMode=1,
                WFMenuItemTitle=title,
            ),
            action("gettext", UUID=label_id, WFTextActionText=title),
            action(
                "setvariable",
                WFVariableName="동작",
                WFInput=attachment(output("Text", label_id)),
            ),
            action("gettext", UUID=new_id(), WFTextActionText=code),
        ]
    actions += [
        action("choosefrommenu", GroupingIdentifier=group, WFControlFlowMode=2, UUID=menu_id),
        action("date", UUID=date_id, WFDateActionMode="Current Date"),
        date_format(stamp_id, date, "yyyy-MM-dd'T'HH-mm-ss"),
        save(chosen, text(f"{FOLDER}/", stamp, "_", chosen, ".txt"), overwrite=False),
        date_format(time_id, date, "HH:mm"),
        action(
            "gettext",
            UUID=note_id,
            WFTextActionText=text(time, " ", label, " 누름\n맥에 반영되기를 기다리는 중"),
        ),
        save(output("Text", note_id), STATUS_FILE, overwrite=True),
        action(
            "notification",
            WFNotificationActionTitle="출퇴근 기록",
            WFNotificationActionBody=text(time, " ", label, "을 iCloud에 저장했어요"),
            WFNotificationActionSound=False,
        ),
    ]
    return {
        "WFWorkflowActions": actions,
        "WFWorkflowClientVersion": "2700.0.4",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowIcon": {
            "WFWorkflowIconStartColor": 4282601983,
            "WFWorkflowIconGlyphNumber": 59771,
        },
        "WFWorkflowImportQuestions": [],
        "WFWorkflowInputContentItemClasses": [],
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowTypes": [],
        "WFWorkflowHasShortcutInputVariables": False,
    }


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    with open(sys.argv[1], "wb") as f:
        plistlib.dump(build(), f, fmt=plistlib.FMT_BINARY)
