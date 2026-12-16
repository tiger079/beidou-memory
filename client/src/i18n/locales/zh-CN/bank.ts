export default {
  breadcrumb: {
    label: '面包屑',
    console: '控制台',
  },
  globalOption: '全局总览 / 控制台',
  switchBank: '切换记忆库',
  loading: '加载记忆库…',
  empty: '暂无记忆库',
  placeholder: '选择记忆库',
  reload: '重新加载记忆库列表',
  loadFailed: '记忆库列表加载失败，请刷新重试',
  noBanksTitle: '还没有记忆库：先在智能体页注册一个智能体，每个智能体对应一个记忆库',
  noBanksAction: '去注册智能体',
  unavailable: {
    title: {
      'not-found': '记忆库不存在',
      forbidden: '无权访问该记忆库',
      deleted: '记忆库已被删除',
      error: '记忆库加载失败',
    },
    desc: {
      'not-found':
        '链接里的库 id 找不到对应的记忆库：可能是链接拼错，或该库已被删除。如果粘贴的是智能体 ID，请改用它的记忆库 ID；可到「智能体」页点「打开库」。也可以回库列表重新选一个。',
      forbidden:
        '当前账号没有访问这个记忆库的权限。请让应用管理员确认可用范围或角色，或改用有权限的库。',
      deleted:
        '这个库刚才还在，现在已被删除（级联删除智能体或手动删库）。本页已停止自动刷新。',
      error: '读取记忆库信息时出错，可能是网络或服务端暂时不可用，可稍后重试。',
    },
    bankId: '记忆库 id',
    backToList: '回库列表',
  },
};
