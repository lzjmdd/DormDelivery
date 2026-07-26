# CloudBase 部署与索引配置

## 一、基本原则

本项目通过 `api` 云函数访问云数据库。小程序客户端不直接读写业务集合。

本文件只列出当前小程序页面、当前云函数业务接口和两个定时任务实际需要的集合与索引。控制台中没有列入本文件的额外索引不需要复制到全新环境。

在 CloudBase 控制台创建下列集合后，将数据权限统一设置为：

```text
所有用户不可读写
```

集合不需要预先定义字段，云函数首次写入文档时会自动生成字段。所有 `_id` 索引由 CloudBase 自动创建，不需要手动重复创建。

## 二、集合清单

| 集合 | 用途 | 初始化方式 |
| --- | --- | --- |
| `users` | OpenID、角色、账号状态、宿舍资料、贡献值、发单次数和未读状态 | 用户首次登录自动创建 |
| `dormBuildings` | 宿舍楼基础数据 | `initDormData` 初始化 |
| `dormRooms` | 房间、楼层和门牌号基础数据 | `initDormData` 初始化 |
| `orders` | 订单、参与者快照、状态、图片、附件、投诉和周结算状态 | 发布订单时创建 |
| `complaints` | 投诉原因、证据、审核结果和订单快照 | 提交投诉时创建 |
| `contributionRecords` | 贡献值变化流水和幂等记录 | 每周结算及投诉事务写入 |
| `quotaRecords` | 发单次数扣减、返还和每周重置流水 | 发单及维护任务写入 |
| `weeklyQuotaRecords` | 每周贡献值与发单次数结算明细、系统汇总 | 每周结算任务写入 |
| `operationLogs` | 用户、管理员、超级管理员和系统操作记录 | 业务操作时写入 |
| `orderMessages` | 按订单隔离的文字与图片消息 | 发送订单消息时创建 |
| `systemRules` | 业务规则数据和每周贡献值补偿池状态 | 云函数自动创建文档 |
| `announcements` | 公告内容、发布状态和发布时间 | 公告 action 写入 |

## 三、索引创建规则

- 字段顺序必须与表格一致。
- `ASC` 表示升序，`DESC` 表示降序。
- 只有明确标记“是”的索引才能开启唯一属性。
- 推荐在空集合上先创建唯一索引，再写入数据。
- 已有环境创建唯一索引前必须检查缺失值、空字符串和重复值。

CloudBase 控制台操作路径：

```text
云开发 → 数据库 → 选择集合 → 索引管理 → 添加索引
```

## 四、users 索引

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `uniq_user_openid` | `openid ASC` | 是 | OpenID 登录查询及一个微信账号只对应一个用户 |
| `idx_building_created_at` | `dormBuildingId ASC`, `createdAt DESC` | 否 | ADMIN 按楼栋分页查询用户 |

不要用自动生成的 `_openid` 索引代替 `openid` 唯一索引，当前代码明确查询业务字段 `openid`。

## 五、dormBuildings 索引

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `uniq_building_id` | `buildingId ASC` | 是 | 楼栋业务编号唯一及资料保存校验 |
| `idx_buildings_enabled_no` | `enabled ASC`, `buildingNo ASC` | 否 | 查询启用楼栋并按楼号排序 |

## 六、dormRooms 索引

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `uniq_room_id` | `roomId ASC` | 是 | 房间业务编号唯一 |
| `idx_rooms_building_enabled_floor` | `buildingId ASC`, `enabled ASC`, `floorNo ASC` | 否 | 查询楼栋现有楼层 |
| `idx_rooms_building_floor_enabled_doorplate` | `buildingId ASC`, `floorNo ASC`, `enabled ASC`, `doorplateNo ASC` | 否 | 三级联动查询当前楼层房间并按门牌号排序 |

## 七、orders 索引

### 1. 唯一性与请求幂等

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `order_no_unique` | `orderNo ASC` | 是 | 保证业务订单编号全局唯一 |
| `publisher_request_unique` | `publisherId ASC`, `clientRequestId ASC` | 是 | 防止同一发布请求重复创建订单和重复扣次数 |

### 2. 可接订单与管理员订单列表

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `idx_building_status_withdrawn_created` | `buildingId ASC`, `status ASC`, `withdrawn ASC`, `createdAt DESC` | 否 | 查询整栋未下架待接订单 |
| `idx_building_floor_status_withdrawn_created` | `buildingId ASC`, `floorNo ASC`, `status ASC`, `withdrawn ASC`, `createdAt DESC` | 否 | 查询指定楼层未下架待接订单 |
| `publisher_created` | `publisherId ASC`, `createdAt DESC` | 否 | “我的发单”分页 |
| `receiver_created` | `receiverId ASC`, `createdAt DESC` | 否 | “我的接单”分页 |

### 3. 定时维护查询

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `idx_waiting_expiration_due` | `status ASC`, `withdrawn ASC`, `expiresAt ASC` | 否 | 扫描已经超过12小时的 WAITING 订单 |
| `idx_waiting_expiration_by_created_at` | `status ASC`, `expiresAt ASC`, `createdAt ASC` | 否 | 定时维护按创建时间扫描未设置 `expiresAt` 的 WAITING 订单 |
| `idx_reward_settlement_by_deadline` | `status ASC`, `rewardStatus ASC`, `complaintStatus ASC`, `complaintDeadline ASC` | 否 | 定时维护按投诉截止时间扫描待处理的完成订单 |
| `idx_reward_settlement_by_completed_at` | `status ASC`, `rewardStatus ASC`, `complaintStatus ASC`, `complaintDeadline ASC`, `completedAt ASC` | 否 | 定时维护按完成时间扫描未设置投诉截止时间的完成订单 |

### 4. 每周贡献值结算

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `idx_weekly_contribution_pending` | `contributionPolicyVersion ASC`, `status ASC`, `weeklyContributionStatus ASC`, `completedAt ASC` | 否 | 查询本周以前待统一结算的完成订单 |

每周结算订单使用：

```text
contributionPolicyVersion = 2
weeklyContributionStatus = PENDING
```

结算成功后改为：

```text
weeklyContributionStatus = SETTLED
```

## 八、complaints 索引

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `uniq_order_id` | `orderId ASC` | 是 | 每个订单最多只能创建一条投诉 |
| `idx_complainant_created_at` | `complainantId ASC`, `createdAt DESC` | 否 | 用户分页查询自己的投诉 |
| `idx_respondent_id` | `respondentId ASC` | 否 | 用户资料变化后同步其作为被投诉人的投诉快照 |
| `idx_reviewer_id` | `reviewerId ASC` | 否 | 管理员资料变化后同步其审核人名称 |
| `idx_status_building_created_at` | `status ASC`, `orderBuildingId ASC`, `createdAt DESC` | 否 | ADMIN 按楼栋和状态查询投诉 |
| `idx_status_created_at` | `status ASC`, `createdAt DESC` | 否 | ADMIN 按状态加载投诉批次，并在服务端校验楼栋和审核人范围 |

## 九、contributionRecords 索引

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `uniq_idempotency_key` | `idempotencyKey ASC` | 是 | 防止同一业务或同一周重复写贡献值流水 |
| `idx_user_created_at` | `userId ASC`, `createdAt DESC` | 否 | 按用户查询贡献值流水 |

## 十、quotaRecords 索引

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `uniq_quota_idempotency` | `idempotencyKey ASC` | 是 | 防止发布扣次数、自然失效返还或周重置重复执行 |

## 十一、weeklyQuotaRecords 索引

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `uniq_weekly_quota_idempotency` | `idempotencyKey ASC` | 是 | 同一用户及同一系统周汇总只能写入一次 |
| `idx_weekly_user_period` | `userId ASC`, `periodEnd DESC` | 否 | 用户查看贡献值与发单次数周结算记录 |

系统周汇总使用：

```text
WEEKLY_CONTRIBUTION_SYSTEM:{weekKey}
```

重复触发同一周结算时会返回 `ALREADY_SETTLED`，不会重复修改贡献值或发单次数。

## 十二、operationLogs 索引

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `idx_operator_building_created_at` | `operatorId ASC`, `targetBuildingId ASC`, `createdAt DESC` | 否 | ADMIN 只查询本人在当前楼栋执行的业务操作 |
| `idx_operator_role_created` | `operatorRole ASC`, `createdAt DESC` | 否 | SUPER_ADMIN 查询全局超级管理操作记录 |

## 十三、orderMessages 索引

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `order_messages_order_created_at` | `orderId ASC`, `createdAt DESC` | 否 | 每个订单独立分页查询聊天消息 |

消息以订单为边界。即使发布者和接单者相同，不同订单也使用不同对话。

## 十四、systemRules 索引

不需要创建额外索引，当前代码使用固定文档 `_id`：

```text
business-rules
weekly-contribution-state
```

`weekly-contribution-state` 保存未发放补偿余额、余额起始时间和最后结算周。集合必须先在控制台创建，文档由云函数自动写入。

## 十五、announcements 索引

| 索引名称 | 字段顺序 | 唯一 | 实际用途 |
| --- | --- | --- | --- |
| `idx_announcement_status_published` | `status ASC`, `publishedAt DESC` | 否 | 按发布时间查询已发布公告 |
| `idx_announcement_created` | `createdAt DESC` | 否 | 按创建时间分页查询公告 |

## 十六、云存储

不需要预先创建目录。前端上传时会按业务生成路径，主要包括：

```text
orders/
complaints/
order-messages/
order-attachments/
```

数据库保存：

- `fileID`
- 原始文件名
- 文件大小
- 文件类型等必要元数据

禁止把 `wxfile://`、`http://tmp`、`http://usr` 等本地临时路径写入数据库。

删除业务记录时不要直接批量删除云存储文件，必须先确认文件没有被其他记录引用。

## 十七、全新环境初始化顺序

1. 创建本文件列出的集合。
2. 将所有集合权限设置为“所有用户不可读写”。
3. 在空集合上创建唯一索引。
4. 创建其余组合索引。
5. 部署 `api` 云函数。
6. 配置临时 `DORM_SEED_TOKEN`。
7. 部署并执行一次 `initDormData`。
8. 删除或更换临时初始化令牌。
9. 部署 `scheduledMaintenance` 并上传触发器。
10. 部署 `weeklyQuotaMaintenance` 并上传触发器。
11. 构建前端并导入微信开发者工具。
12. 首次登录并完善普通用户资料。
13. 在控制台手工设置第一个 `SUPER_ADMIN`。
14. 通过超级管理端任命楼栋管理员。
