import { Tab, Tabs } from "@heroui/react";
import { useAtom } from "jotai";
import { listTabAtom } from "~/common/store";
import { ListTabType } from "~/common/types";

export const ListTabs = () => {
  const [listTab, setListTab] = useAtom(listTabAtom);

  const tabs = [
    { key: ListTabType.ALL, label: "全部" },
    { key: ListTabType.DONE, label: "已掌握" },
    { key: ListTabType.UNDONE, label: "未掌握" },
  ];

  return (
    <Tabs
      aria-label="tabs"
      selectedKey={listTab}
      defaultSelectedKey={ListTabType.ALL}
      onSelectionChange={(key) => {
        setListTab(key as ListTabType);
      }}
    >
      {tabs.map(({ key, label }) => (
        <Tab key={key} title={label} />
      ))}
    </Tabs>
  );
};
